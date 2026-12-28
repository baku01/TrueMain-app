package lol.truemain.mobile.data

import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.Locale
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lol.truemain.mobile.lcu.get
import lol.truemain.mobile.lcu.int
import lol.truemain.mobile.lcu.items
import lol.truemain.mobile.lcu.list
import lol.truemain.mobile.lcu.str
import lol.truemain.mobile.lcu.string
import okhttp3.OkHttpClient
import okhttp3.Request

data class Champion(val id: Int, val alias: String, val name: String, val title: String, val tags: List<String>)

data class SummonerSpell(
    val id: Int,
    val key: String,
    val name: String,
    val description: String,
    val image: String,
    /** Game modes the spell exists in (`CLASSIC`, `ARAM`…). */
    val modes: List<String>,
)

data class Perk(val id: Int, val name: String, val icon: String, val shortDesc: String)

data class PerkStyle(val id: Int, val name: String, val icon: String, val slots: List<List<Int>>)

data class Item(val id: Int, val name: String, val iconUrl: String? = null)

/** Everything the screens name and draw: champions, spells, runes, items. */
class GameData(
    val version: String,
    val champions: Map<Int, Champion>,
    val spells: Map<Int, SummonerSpell>,
    val perks: Map<Int, Perk>,
    val styles: List<PerkStyle>,
    val items: Map<Int, Item>,
) {
    fun champion(id: Int?): Champion? = id?.let(champions::get)
    fun championName(id: Int?): String = champion(id)?.name ?: ""
    fun championSplash(id: Int?): String? = champion(id)?.alias?.takeIf { it.isNotEmpty() }?.let { "$DDRAGON/cdn/img/champion/splash/${it}_0.jpg" }
    fun spellIcon(id: Int?): String? = id?.let(spells::get)?.let { "$DDRAGON/cdn/$version/img/spell/${it.image}" }
    fun itemIcon(id: Int?): String? = id?.takeIf { it > 0 }?.let {
        items[it]?.iconUrl ?: "$DDRAGON/cdn/$version/img/item/$it.png"
    }
    fun profileIcon(id: Int?): String? = id?.let { "$DDRAGON/cdn/$version/img/profileicon/$it.png" }
    fun perkIcon(id: Int?): String? = id?.let(perks::get)?.icon
    fun styleIcon(id: Int?): String? = styles.firstOrNull { it.id == id }?.icon

    /** The stat shards' three rows, as the client lists them since patch 14.1. */
    val shardRows: List<List<Int>> = listOf(listOf(5008, 5005, 5007), listOf(5008, 5010, 5001), listOf(5011, 5013, 5001))
}

/** Image addresses that need no game data: Community Dragon serves the client's own assets. */
object Art {
    private const val GAME_DATA = "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default"

    fun championIcon(id: Int?): String? = id?.takeIf { it > 0 }?.let { "$GAME_DATA/v1/champion-icons/$it.png" }
    fun championTile(championId: Int, skinId: Int): String = "$GAME_DATA/v1/champion-tiles/$championId/$skinId.jpg"
    fun championSplash(championId: Int, skinId: Int): String = "$GAME_DATA/v1/champion-splashes/$championId/$skinId.jpg"

    /** A client asset path (`/lol-game-data/assets/ASSETS/…`) as Community Dragon serves it. */
    fun lcuAsset(path: String?): String? {
        if (path.isNullOrBlank()) return null
        val relative = path.substringAfter("/lol-game-data/assets/", missingDelimiterValue = "").ifEmpty { return null }
        return "$GAME_DATA/${relative.lowercase()}"
    }
}

const val DDRAGON = "https://ddragon.leagueoflegends.com"

/**
 * Data Dragon's data for the current patch, in the phone's language when Riot
 * has it, kept on disk so a second launch draws at once and a phone offline
 * from the internet (but on the desktop's Wi-Fi) still names its champions.
 */
class StaticData(private val http: OkHttpClient, private val cacheDir: File, private val scope: CoroutineScope) {
    private val _data = MutableStateFlow<GameData?>(null)
    val data: StateFlow<GameData?> = _data.asStateFlow()
    private val _preview = MutableStateFlow<GameData?>(null)
    val preview = _preview.asStateFlow()
    private val _failed = MutableStateFlow(false)
    val failed = _failed.asStateFlow()
    private val loading = Mutex()

    private val language: String = when (Locale.getDefault().language) {
        "pt" -> "pt_BR"
        "es" -> "es_ES"
        "fr" -> "fr_FR"
        "de" -> "de_DE"
        else -> "en_US"
    }

    fun retry() {
        if (_failed.compareAndSet(true, false)) scope.launch { load() }
    }

    suspend fun load(): GameData? = loading.withLock {
        _data.value?.let { return it }
        _failed.value = false
        val loaded = withContext(Dispatchers.IO) {
            // A previous release could leave the marker pointing at a partial download.
            val previous = runCatching { cachedSet() }.getOrNull()
            _data.value = previous
            val version = runCatching { fetch("$DDRAGON/api/versions.json")[0].string }.getOrNull()
                ?: previous?.version ?: cached("version")?.string
            if (version == null || version == previous?.version) previous
            else runCatching {
                read(version, online = true) { if (previous == null) _preview.value = it }
            }.getOrNull() ?: previous
        }
        _data.value = loaded
        _failed.value = loaded == null
        if (loaded != null) {
            _preview.value = null
            scope.launch(Dispatchers.IO) {
                runCatching { supplement(loaded) }.onSuccess { _data.value = it }
            }
        }
        loaded
    }

    private fun cachedSet(): GameData? {
        val marker = cached("version")?.string
        val suffix = "-$language.json"
        val files = file("version").parentFile?.listFiles().orEmpty()
            .filter { it.name.startsWith("champion-") && it.name.endsWith(suffix) }
            .sortedByDescending { it.lastModified() }
        val versions = listOfNotNull(marker) + files.map { it.name.removePrefix("champion-").removeSuffix(suffix) }
        var partial: GameData? = null
        for (version in versions.distinct()) {
            val complete = runCatching {
                read(version, online = false) { if (partial == null) partial = it }
            }.getOrNull()
            if (complete != null) return complete
        }
        // Only show a partial roster once every complete local set has been ruled out.
        _preview.value = partial
        return null
    }

    private fun read(version: String, online: Boolean, onRoster: (GameData) -> Unit): GameData {
        val base = "$DDRAGON/cdn/$version/data/$language"
        var persisted = true
        fun required(key: String, fileName: String): JsonElement {
            val name = "$key-$version-$language"
            fun usable(value: JsonElement): Boolean {
                if (key == "runes") return value.items.any { it.int("id") != null }
                val rows = value["data"] as? JsonObject ?: return false
                return if (key == "item") rows.keys.any { it.toIntOrNull() != null }
                else rows.values.any { it.str("key")?.toIntOrNull() != null }
            }
            cached(name)?.takeIf(::usable)?.let { return it }
            check(online)
            val value = fetch("$base/$fileName.json")
            check(usable(value))
            if (!save(name, value)) persisted = false
            return value
        }

        val champions = required("champion", "champion")
        val roster = (champions["data"] as? JsonObject).orEmpty().values.mapNotNull { champion ->
            val id = champion.str("key")?.toIntOrNull() ?: return@mapNotNull null
            id to Champion(id, champion.str("id").orEmpty(), champion.str("name").orEmpty(), champion.str("title").orEmpty(), champion.list("tags").mapNotNull { it.string })
        }.toMap()
        check(roster.isNotEmpty())
        onRoster(GameData(version, roster, emptyMap(), emptyMap(), emptyList(), emptyMap()))
        val spells = required("summoner", "summoner")
        val runes = required("runes", "runesReforged")
        val items = required("item", "item")
        val perkMap = HashMap<Int, Perk>()
        val styles = runes.items.mapNotNull { style ->
            val id = style.int("id") ?: return@mapNotNull null
            val slots = style.list("slots").map { slot ->
                slot.list("runes").mapNotNull { rune ->
                    val runeId = rune.int("id") ?: return@mapNotNull null
                    // Data Dragon's own icon and text in the phone's language win over Community Dragon's.
                    perkMap[runeId] = Perk(
                        runeId,
                        rune.str("name").orEmpty(),
                        "$DDRAGON/cdn/img/${rune.str("icon")}",
                        rune.str("shortDesc").orEmpty().replace(Regex("<[^>]+>"), ""),
                    )
                    runeId
                }
            }
            PerkStyle(id, style.str("name").orEmpty(), "$DDRAGON/cdn/img/${style.str("icon")}", slots)
        }

        val itemMap = HashMap<Int, Item>()
        for ((key, item) in (items["data"] as? JsonObject).orEmpty()) {
            val id = key.toIntOrNull() ?: continue
            val image = item["image"].str("full")?.takeIf { it.isNotEmpty() }
            val ddIcon = image?.let { "$DDRAGON/cdn/$version/img/item/$it" }
            itemMap[id] = Item(id, item.str("name").orEmpty(), ddIcon)
        }

        val summoners = (spells["data"] as? JsonObject).orEmpty().values.mapNotNull { spell ->
            val id = spell.str("key")?.toIntOrNull() ?: return@mapNotNull null
            id to SummonerSpell(
                id, spell.str("id").orEmpty(), spell.str("name").orEmpty(), spell.str("description").orEmpty(),
                spell["image"].str("full").orEmpty(), spell.list("modes").mapNotNull { it.string },
            )
        }.toMap()
        check(summoners.isNotEmpty() && styles.isNotEmpty() && itemMap.isNotEmpty())
        if (online && persisted) save("version", JsonPrimitive(version))
        return GameData(version, roster, summoners, perkMap, styles, itemMap)
    }

    /** Additional shards and mode-specific items never hold up the draft. */
    private fun supplement(data: GameData): GameData {
        val version = data.version
        val shardsLanguage = if (language == "en_US") "default" else language.lowercase()
        val perks = runCatching {
            load("perks-$shardsLanguage", "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/$shardsLanguage/v1/perks.json")
        }.getOrNull()
        // Community Dragon's items.json covers every client item (Arena, ARAM, Ornn, quest/boots upgrades)
        // that Data Dragon's item.json omits or renames.
        val cdragonItems = runCatching {
            load("cdragon-items-$version", "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/items.json")
        }.getOrNull()

        val perkMap = HashMap<Int, Perk>()
        for (perk in perks.items) {
            val id = perk.int("id") ?: continue
            perkMap[id] = Perk(id, perk.str("name").orEmpty(), Art.lcuAsset(perk.str("iconPath")).orEmpty(), perk.str("shortDesc").orEmpty())
        }
        val itemMap = HashMap<Int, Item>()
        for (item in cdragonItems.items) {
            val id = item.int("id") ?: continue
            val icon = Art.lcuAsset(item.str("iconPath"))
            itemMap[id] = Item(id, item.str("name").orEmpty(), icon)
        }
        for ((id, item) in data.items) itemMap[id] = if (item.iconUrl == null) item.copy(iconUrl = itemMap[id]?.iconUrl) else item
        return GameData(version, data.champions, data.spells, perkMap + data.perks, data.styles, itemMap)
    }

    private fun load(name: String, url: String): JsonElement = cached(name) ?: fetch(url).also { save(name, it) }

    private fun fetch(url: String): JsonElement =
        http.newCall(Request.Builder().url(url).build()).execute().use { response ->
            check(response.isSuccessful) { "$url answered ${response.code}" }
            Json.parseToJsonElement(response.body.string())
        }

    private fun file(name: String) = File(cacheDir, "static/$name.json")

    private fun cached(name: String): JsonElement? =
        file(name).takeIf { it.exists() }?.let { runCatching { Json.parseToJsonElement(it.readText()) }.getOrNull() }

    private fun save(name: String, value: JsonElement): Boolean = runCatching {
        val target = file(name)
        target.parentFile?.mkdirs()
        val tmp = File(target.parentFile, "${target.name}.part")
        tmp.writeText(value.toString())
        Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        true
    }.getOrDefault(false)
}
