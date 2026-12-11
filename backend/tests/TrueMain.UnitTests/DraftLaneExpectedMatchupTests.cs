using Core.Lol.Draft;
using TrueMain.Services.Champions.Draft;

namespace TrueMain.UnitTests;

/// <summary>
/// The lane matchup is set against what both lane rates predict, not against the
/// pick's own rate alone: otherwise a strong opponent is a constant offset in every
/// pick's delta, which the per-pick shrinkage turns into a ranking by sample size.
/// </summary>
public class DraftLaneExpectedMatchupTests
{
    private const string Patch = "16.19";
    private const int Opponent = 9;
    private const int Other = 10;

    private static readonly DraftScoringWeights Weights = DraftScoringWeights.Default;
    private static readonly DraftPatchScope Scope = new(Patch, null);
    private static readonly Dictionary<int, double> NoShares = [];
    private static readonly Dictionary<int, double> OpponentOnOurLane = new() { [Opponent] = 1d };

    /// <summary>
    /// The opponent wins 53% on a 50% lane; the other lane opponent 47%. No pick has
    /// any interaction with either: each wins 47% into the first and 53% into the
    /// second, 50% overall.
    /// </summary>
    private static readonly Dictionary<int, double> Rates = new() { [Opponent] = 0.53, [Other] = 0.47 };

    private static DraftLaneReader.MatchupRow Row(int opponent, int games, int wins)
        => new(1, opponent, Patch, games, wins, 0, 0);

    private static DraftLaneRecord NoInteraction(int gamesPerOpponent)
        => DraftLaneReader.BuildRecord(
            [
                Row(Opponent, gamesPerOpponent, (int)Math.Round(gamesPerOpponent * 0.47)),
                Row(Other, gamesPerOpponent, (int)Math.Round(gamesPerOpponent * 0.53)),
            ],
            Scope,
            laneAverage: 0.5,
            opponentRates: Rates);

    [Fact]
    public void AStrongOpponentWithNoInteractionGivesNoPickAnEdgeFromItsSampleSize()
    {
        var big = NoInteraction(4_000);
        var thin = NoInteraction(100);

        Assert.Equal(0d, big.Versus[Opponent].Delta, 9);
        Assert.Equal(0d, thin.Versus[Opponent].Delta, 9);

        var bigScore = DraftCandidateScorer.Score(1, big, OpponentOnOurLane, NoShares, 0.5, [], Weights).Score;
        var thinScore = DraftCandidateScorer.Score(2, thin, OpponentOnOurLane, NoShares, 0.5, [], Weights).Score;
        var unmeasuredScore = DraftCandidateScorer.Score(3, DraftLaneRecord.Empty, OpponentOnOurLane, NoShares, 0.5, [], Weights).Score;

        // Before: against the pick's own rate, 4,000 games −0.03 × 4000/4400 ≈ −0.027,
        // 100 games −0.03 × 100/500 = −0.006, unmeasured 0 — two points from sample size alone.
        Assert.Equal(0d, bigScore, 9);
        Assert.Equal(0d, thinScore, 9);
        Assert.Equal(0d, unmeasuredScore, 9);
    }

    [Fact]
    public void TheBlindTermCarriesNoOpponentStrengthEither()
    {
        var shares = new Dictionary<int, double> { [Opponent] = 1_000, [Other] = 1_000 };

        var big = DraftCandidateScorer.Score(1, NoInteraction(4_000), new Dictionary<int, double>(), shares, 0.5, [], Weights);

        Assert.Equal(0d, big.Blind.Delta, 9);
        Assert.Equal(0, big.Blind.LosingInto);
    }

    [Fact]
    public void ARealInteractionIsReadAsSuch()
    {
        // The 53% opponent held to even by a 50% pick: +3 points for the pick.
        var record = DraftLaneReader.BuildRecord(
            [Row(Opponent, 1_000, 500), Row(Other, 1_000, 500)],
            Scope,
            laneAverage: 0.5,
            opponentRates: new Dictionary<int, double> { [Opponent] = 0.53, [Other] = 0.5 });

        Assert.Equal(0.03, record.Versus[Opponent].Delta, 9);
        Assert.Equal(0d, record.Versus[Other].Delta, 9);
    }

    [Fact]
    public void TheOpponentsEdgeIsMeasuredAgainstThePopulationsOwnAverage()
    {
        // Tracked players win 52% on the lane; the opponent's mains 55% (+3 over that);
        // the pick wins 52% overall and 49% into it — exactly what the rates predict.
        var record = DraftLaneReader.BuildRecord(
            [Row(Opponent, 1_000, 490), Row(Other, 1_000, 550)],
            Scope,
            laneAverage: 0.52,
            opponentRates: new Dictionary<int, double> { [Opponent] = 0.55, [Other] = 0.49 });

        Assert.Equal(0d, record.Versus[Opponent].Delta, 9);
        Assert.Equal(0d, record.Versus[Other].Delta, 9);
        Assert.Equal(0.49, DraftLaneReader.ExpectedVersus(0.52, 0.52, 0.55), 9);
    }

    [Fact]
    public void AnOpponentWithNoRateCountsAsTheLanesAverage()
    {
        var record = DraftLaneReader.BuildRecord(
            [Row(Opponent, 1_000, 470), Row(Other, 1_000, 530)],
            Scope,
            laneAverage: 0.5,
            opponentRates: new Dictionary<int, double>());

        Assert.Equal(-0.03, record.Versus[Opponent].Delta, 9);
        Assert.Equal(0.03, record.Versus[Other].Delta, 9);
    }

    [Fact]
    public void BansStillReadHowFarThePickIsBehindIntoTheOpponent()
    {
        var record = NoInteraction(4_000);

        // A ban protects against the loss itself: the opponent's strength is the point.
        Assert.Equal(-0.03, record.BehindInto![Opponent].Delta, 9);
        Assert.Same(record.BehindInto, record.Threats);

        var bans = DraftBanScorer.Rank(
            [new DraftPoolEntry(1, 1d)],
            new Dictionary<int, DraftLaneRecord> { [1] = record },
            new Dictionary<int, double> { [Opponent] = 1_000, [Other] = 1_000 },
            new HashSet<int>(),
            Weights);

        Assert.Equal(Opponent, Assert.Single(bans).ChampionId);
    }

    [Fact]
    public void TheLaneRatesFallBackPerChampionAndSkipTheUnmeasured()
    {
        var scope = new DraftPatchScope("16.19", "16.18");
        List<DraftLaneReader.LaneRateRow> rows =
        [
            // Measured on the current patch: read from it alone.
            new(1, "16.19", DraftLaneReader.MinCurrentPatchGames, DraftLaneReader.MinCurrentPatchGames / 2),
            new(1, "16.18", 5_000, 4_000),
            // Thin on the current patch: the previous one is added.
            new(2, "16.19", 100, 60),
            new(2, "16.18", 300, 150),
            // Under the floor even on the window: no rate.
            new(3, "16.19", 10, 9),
            new(3, "16.18", DraftLaneReader.MinOpponentRateGames - 11, 30),
        ];

        var rates = DraftLaneReader.LaneRates(rows, scope);

        Assert.Equal(0.5, rates[1], 9);
        Assert.Equal(210d / 400, rates[2], 9);
        Assert.False(rates.ContainsKey(3));
    }
}
