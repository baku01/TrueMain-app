using Core.Lol.Draft;
using Core.Lol.Ranking;
using Data;
using Data.Entities;
using Microsoft.EntityFrameworkCore;
using TrueMain.Services.Champions.Scopes;

namespace TrueMain.Services.Champions.Draft;

/// <summary>One champion's record at a lane, against every opponent it met there.</summary>
/// <param name="Games">The champion's games at the lane, every opponent included.</param>
/// <param name="Wins">Of <paramref name="Games"/>, those won.</param>
/// <param name="Versus">
/// Per opponent: win rate into it minus what the two lane rates predict for the
/// pair — the champion's own rate, less how much stronger than the lane's average
/// the opponent is (<see cref="DraftLaneReader.ExpectedVersus"/>) — and the games
/// behind it. The opponent's own strength is not in it: what every pick loses to a
/// strong opponent is no offset that shrinkage would turn into a ranking by sample size.
/// </param>
/// <param name="LanePhase">Per opponent: lanes won and lost at 15 minutes (decided lanes only).</param>
/// <param name="Patch">The patch the record was read from, or the two-patch window it fell back to.</param>
/// <param name="BehindInto">
/// Per opponent: win rate into it minus the champion's own rate at the lane, the
/// opponent's strength included — how far the champion is behind into it, what a ban
/// protects against (<see cref="DraftBanScorer"/>). Null reads as <paramref name="Versus"/>.
/// </param>
public sealed record DraftLaneRecord(
    int Games,
    int Wins,
    IReadOnlyDictionary<int, DraftComponent> Versus,
    IReadOnlyDictionary<int, (int Wins, int Losses)> LanePhase,
    string? Patch,
    IReadOnlyDictionary<int, DraftComponent>? BehindInto = null)
{
    public static readonly DraftLaneRecord Empty = new(
        0, 0, new Dictionary<int, DraftComponent>(), new Dictionary<int, (int, int)>(), null);

    /// <summary>The ban reading: <see cref="BehindInto"/>, or <see cref="Versus"/> when a record carries no other.</summary>
    public IReadOnlyDictionary<int, DraftComponent> Threats => BehindInto ?? Versus;
}

public interface IDraftLaneReader
{
    /// <summary>Each champion's matchup record at <paramref name="position"/>.</summary>
    Task<IReadOnlyDictionary<int, DraftLaneRecord>> ReadRecordsAsync(
        IReadOnlyCollection<int> championIds,
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct);

    /// <summary>
    /// How often each champion is played at <paramref name="position"/>, as games —
    /// the weight of each possible lane opponent.
    /// </summary>
    Task<IReadOnlyDictionary<int, double>> ReadLaneSharesAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct);

    /// <summary>
    /// The average win rate of the tracked players at <paramref name="position"/> —
    /// what a champion's own win rate there is measured against.
    /// </summary>
    Task<double> ReadLaneAverageAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct);
}

/// <summary>
/// The lane reads both draft answers share — picks and bans ask the same two
/// questions of the same tables.
/// </summary>
/// <remarks>
/// <para>
/// Matchups come from <c>champion_matchup_stats</c>, the table the matchup page
/// reads, scoped to the requested bracket. Lane shares come from the
/// <c>ALLY</c> synergy baselines — every champion on a tracked player's team at
/// that lane — for the reason <see cref="LanePriorQueryService"/> reads them: the
/// matchup table only covers champions our population mains, and the opponents
/// we need weighted are everybody's.
/// </para>
/// <para>
/// <b>Patch fallback per champion.</b> A champion's record is read from the
/// current patch when it has <see cref="MinCurrentPatchGames"/> there, and from
/// the current and previous patches summed otherwise; the lane shares likewise
/// against <see cref="MinCurrentPatchLaneGames"/>. Per champion, not per draft:
/// on patch day the popular picks are already measured while a niche one is not.
/// </para>
/// </remarks>
public sealed class DraftLaneReader(TrueMainDbContext db, IChampionReadCache cache) : IDraftLaneReader
{
    /// <summary>A champion's games at the lane on the current patch before its previous patch stops being added.</summary>
    internal const int MinCurrentPatchGames = 200;

    /// <summary>The lane's games on the current patch before the shares stop adding the previous one.</summary>
    internal const int MinCurrentPatchLaneGames = 2_000;

    /// <summary>
    /// An opponent's own games at the lane before its win rate there enters the
    /// matchup's expectation; below it, it counts as the lane's average. The enemy
    /// term's baseline floor (<see cref="DraftEnemyReader.MinBaselineGames"/>).
    /// </summary>
    internal const int MinOpponentRateGames = DraftEnemyReader.MinBaselineGames;

    public async Task<IReadOnlyDictionary<int, DraftLaneRecord>> ReadRecordsAsync(
        IReadOnlyCollection<int> championIds,
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
    {
        if (championIds.Count == 0)
        {
            return new Dictionary<int, DraftLaneRecord>();
        }

        var pool = championIds.Distinct().Order().ToList();
        return await cache.GetOrComputeAsync(
            $"champions:draft:lane-records:{position}:{string.Join(',', pool)}:{scope.Token}"
                + $":{EloBracket.ResolveToken(eloBracket)}",
            token => ComputeRecordsAsync(pool, position, scope, eloBracket, token),
            ct);
    }

    public Task<IReadOnlyDictionary<int, double>> ReadLaneSharesAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
        => cache.GetOrComputeAsync(
            $"champions:draft:lane-shares:{position}:{scope.Token}:{EloBracket.ResolveToken(eloBracket)}",
            token => ComputeLaneSharesAsync(position, scope, eloBracket, token),
            ct);

    public Task<double> ReadLaneAverageAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
        => cache.GetOrComputeAsync(
            $"champions:draft:lane-average:{position}:{scope.Token}:{EloBracket.ResolveToken(eloBracket)}",
            token => ComputeLaneAverageAsync(position, scope, eloBracket, token),
            ct);

    /// <summary>
    /// Each champion's own win rate at <paramref name="position"/> — the matchup's
    /// expectation reads the opponent's from it — with the patch fallback per
    /// champion; champions under <see cref="MinOpponentRateGames"/> are left out.
    /// </summary>
    private Task<IReadOnlyDictionary<int, double>> ReadLaneRatesAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
        => cache.GetOrComputeAsync(
            $"champions:draft:lane-rates:{position}:{scope.Token}:{EloBracket.ResolveToken(eloBracket)}",
            token => ComputeLaneRatesAsync(position, scope, eloBracket, token),
            ct);

    /// <summary>
    /// From the <c>SELF</c> synergy baselines, the population of
    /// <see cref="ComputeLaneAverageAsync"/>: the rate is set against that average.
    /// </summary>
    private async Task<IReadOnlyDictionary<int, double>> ComputeLaneRatesAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
    {
        var query = db.ChampionSynergyBaselineStats
            .AsNoTracking()
            .Where(b => b.Side == SynergyBaselineSide.Self && b.TeamPosition == position);

        var window = scope.Window;
        if (window is not null)
        {
            query = query.Where(b => window.Contains(b.Patch));
        }

        var bands = EloBracket.ResolveFilterOrEmpty(eloBracket);
        if (bands is not null)
        {
            query = query.Where(b => bands.Contains(b.EloBracket));
        }

        var rows = await query
            .GroupBy(b => new { b.ChampionId, b.Patch })
            .Select(g => new LaneRateRow(g.Key.ChampionId, g.Key.Patch, g.Sum(b => (long)b.Games), g.Sum(b => (long)b.Wins)))
            .ToListAsync(ct);

        return LaneRates(rows, scope);
    }

    /// <summary>
    /// Folds the <c>SELF</c> rows into each champion's rate, on the current patch
    /// alone or on the window when the current patch is thin — the rule of
    /// <see cref="BuildRecord"/>.
    /// </summary>
    internal static Dictionary<int, double> LaneRates(IReadOnlyList<LaneRateRow> rows, DraftPatchScope scope)
    {
        var rates = new Dictionary<int, double>();
        foreach (var champion in rows.GroupBy(row => row.ChampionId))
        {
            var current = scope.Current is null
                ? champion.ToList()
                : champion.Where(row => row.Patch == scope.Current).ToList();
            var fallBack = scope.Current is not null
                && scope.Previous is not null
                && current.Sum(row => row.Games) < MinCurrentPatchGames;
            var used = fallBack ? champion.ToList() : current;
            var games = used.Sum(row => row.Games);
            if (games >= MinOpponentRateGames)
            {
                rates[champion.Key] = (double)used.Sum(row => row.Wins) / games;
            }
        }

        return rates;
    }

    /// <summary>
    /// What the lane rates predict for a champion into an opponent, additively:
    /// its own rate, less the opponent's edge over the lane's average. Both rates
    /// are the tracked players' own (<c>SELF</c>), so the average they are set
    /// against is that population's. An opponent with no rate counts as average.
    /// </summary>
    /// <param name="ownRate">The champion's win rate at the lane.</param>
    /// <param name="laneAverage">The lane's average win rate, in the population of both rates.</param>
    /// <param name="opponentRate">The opponent's own win rate at the lane, null when unmeasured.</param>
    internal static double ExpectedVersus(double ownRate, double laneAverage, double? opponentRate)
        => ownRate + laneAverage - (opponentRate ?? laneAverage);

    /// <summary>
    /// From the <c>SELF</c> synergy baselines — the tracked players' own games at
    /// the lane, the same population <c>champion_matchup_stats</c> counts — over
    /// the whole window: an average over every champion is never thin. 0.5 when
    /// nothing is stored.
    /// </summary>
    private async Task<double> ComputeLaneAverageAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
    {
        var query = db.ChampionSynergyBaselineStats
            .AsNoTracking()
            .Where(b => b.Side == SynergyBaselineSide.Self && b.TeamPosition == position);

        var window = scope.Window;
        if (window is not null)
        {
            query = query.Where(b => window.Contains(b.Patch));
        }

        var bands = EloBracket.ResolveFilterOrEmpty(eloBracket);
        if (bands is not null)
        {
            query = query.Where(b => bands.Contains(b.EloBracket));
        }

        var totals = await query
            .GroupBy(_ => 1)
            .Select(g => new { Games = g.Sum(b => (long)b.Games), Wins = g.Sum(b => (long)b.Wins) })
            .FirstOrDefaultAsync(ct);

        return totals is null || totals.Games == 0 ? 0.5d : (double)totals.Wins / totals.Games;
    }

    private async Task<IReadOnlyDictionary<int, DraftLaneRecord>> ComputeRecordsAsync(
        IReadOnlyList<int> pool,
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
    {
        var query = db.ChampionMatchupStats
            .AsNoTracking()
            .Where(m => m.TeamPosition == position && pool.Contains(m.ChampionId));

        var window = scope.Window;
        if (window is not null)
        {
            query = query.Where(m => window.Contains(m.Patch));
        }

        // Null = every band, no clause — the same resolution the matchup page uses.
        var bands = EloBracket.ResolveFilterOrEmpty(eloBracket);
        if (bands is not null)
        {
            query = query.Where(m => bands.Contains(m.EloBracket));
        }

        var rows = await query
            .GroupBy(m => new { m.ChampionId, m.OpponentChampionId, m.Patch })
            .Select(g => new MatchupRow(
                g.Key.ChampionId,
                g.Key.OpponentChampionId,
                g.Key.Patch,
                g.Sum(m => m.Games),
                g.Sum(m => m.Wins),
                g.Sum(m => m.LaneWins),
                g.Sum(m => m.LaneLosses)))
            .ToListAsync(ct);
        if (rows.Count == 0)
        {
            return new Dictionary<int, DraftLaneRecord>();
        }

        var laneAverage = await ReadLaneAverageAsync(position, scope, eloBracket, ct);
        var opponentRates = await ReadLaneRatesAsync(position, scope, eloBracket, ct);

        return rows
            .GroupBy(row => row.ChampionId)
            .ToDictionary(
                group => group.Key,
                group => BuildRecord(group.ToList(), scope, laneAverage, opponentRates));
    }

    /// <summary>
    /// Folds one champion's rows into its record, on the current patch alone or
    /// on the window when the current patch is thin.
    /// </summary>
    /// <param name="rows">The champion's matchup rows, its own side's wins.</param>
    /// <param name="scope">The draft's patch window.</param>
    /// <param name="laneAverage">The lane's average win rate, what <paramref name="opponentRates"/> are set against.</param>
    /// <param name="opponentRates">
    /// Each opponent's own win rate at the lane; an opponent missing from it (or no
    /// map at all) counts as the lane's average, its matchup then against the champion's rate alone.
    /// </param>
    internal static DraftLaneRecord BuildRecord(
        IReadOnlyList<MatchupRow> rows,
        DraftPatchScope scope,
        double laneAverage = 0.5d,
        IReadOnlyDictionary<int, double>? opponentRates = null)
    {
        var current = scope.Current is null
            ? rows
            : rows.Where(row => row.Patch == scope.Current).ToList();
        var fallBack = scope.Current is not null
            && scope.Previous is not null
            && current.Sum(row => row.Games) < MinCurrentPatchGames;
        var used = fallBack ? rows : current;

        var games = used.Sum(row => row.Games);
        if (games == 0)
        {
            return DraftLaneRecord.Empty;
        }

        var wins = used.Sum(row => row.Wins);
        var overallRate = (double)wins / games;
        var versus = new Dictionary<int, DraftComponent>();
        var behindInto = new Dictionary<int, DraftComponent>();
        var lanePhase = new Dictionary<int, (int Wins, int Losses)>();
        foreach (var opponent in used.GroupBy(row => row.OpponentChampionId))
        {
            var opponentGames = opponent.Sum(row => row.Games);
            if (opponentGames == 0)
            {
                continue;
            }

            var rate = (double)opponent.Sum(row => row.Wins) / opponentGames;
            double? opponentRate = opponentRates is not null && opponentRates.TryGetValue(opponent.Key, out var known)
                ? known
                : null;
            versus[opponent.Key] = new DraftComponent(
                rate - ExpectedVersus(overallRate, laneAverage, opponentRate), opponentGames);
            behindInto[opponent.Key] = new DraftComponent(rate - overallRate, opponentGames);
            lanePhase[opponent.Key] = (opponent.Sum(row => row.LaneWins), opponent.Sum(row => row.LaneLosses));
        }

        var patch = scope.Current is null
            ? null
            : fallBack ? $"{scope.Current}+{scope.Previous}" : scope.Current;
        return new DraftLaneRecord(games, wins, versus, lanePhase, patch, behindInto);
    }

    private async Task<IReadOnlyDictionary<int, double>> ComputeLaneSharesAsync(
        string position,
        DraftPatchScope scope,
        string? eloBracket,
        CancellationToken ct)
    {
        var query = db.ChampionSynergyBaselineStats
            .AsNoTracking()
            .Where(b => b.Side == SynergyBaselineSide.Ally && b.TeamPosition == position);

        var window = scope.Window;
        if (window is not null)
        {
            query = query.Where(b => window.Contains(b.Patch));
        }

        var bands = EloBracket.ResolveFilterOrEmpty(eloBracket);
        if (bands is not null)
        {
            query = query.Where(b => bands.Contains(b.EloBracket));
        }

        var rows = await query
            .GroupBy(b => new { b.ChampionId, b.Patch })
            .Select(g => new { g.Key.ChampionId, g.Key.Patch, Games = g.Sum(b => b.Games) })
            .ToListAsync(ct);

        var onCurrent = scope.Current is not null
            && (scope.Previous is null
                || rows.Where(row => row.Patch == scope.Current).Sum(row => row.Games) >= MinCurrentPatchLaneGames);

        return rows
            .Where(row => !onCurrent || row.Patch == scope.Current)
            .GroupBy(row => row.ChampionId)
            .ToDictionary(group => group.Key, group => (double)group.Sum(row => row.Games));
    }

    /// <summary>One champion's <c>SELF</c> games and wins at the lane on one patch, every band summed.</summary>
    internal sealed record LaneRateRow(int ChampionId, string Patch, long Games, long Wins);

    internal sealed record MatchupRow(
        int ChampionId,
        int OpponentChampionId,
        string Patch,
        int Games,
        int Wins,
        int LaneWins,
        int LaneLosses);
}
