package dev.kore.bff.records

import io.kotest.assertions.throwables.shouldThrow
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import io.kotest.matchers.shouldNotBe
import io.kotest.matchers.string.shouldContain
import io.kotest.matchers.string.shouldMatch

private data class RecordedChange(
    val subjectKey: String,
    val kind: ChangeKind,
    val fields: Map<String, String>,
)

// Holds subjects, aliases and changes in memory, with the same rule the alias table has: one alias
// names one subject. Each test starts no database, so it checks only the resolver's rules.
private class FakeSubjectStore : SubjectStore {
    private val subjects = mutableSetOf<String>()
    private val aliases = mutableMapOf<Alias, String>()
    val changes = mutableListOf<RecordedChange>()

    override fun subjectOf(alias: Alias): String? = aliases[alias]

    override fun isLive(subjectKey: String): Boolean =
        subjectKey in subjects &&
            changes.lastOrNull { it.subjectKey == subjectKey }?.kind != ChangeKind.DROPPED

    override fun insertSubject(subjectKey: String) {
        subjects += subjectKey
    }

    override fun linkAlias(
        alias: Alias,
        subjectKey: String,
    ) {
        check(alias !in aliases) { "the alias ${alias.name} already names a subject" }
        aliases[alias] = subjectKey
    }

    override fun recordChange(
        subjectKey: String,
        kind: ChangeKind,
        fields: Map<String, String>,
    ) {
        changes += RecordedChange(subjectKey, kind, fields)
    }
}

private fun titled(name: String) = Alias(AliasKind.TITLE, name)

private fun ideaFile(name: String) = Alias(AliasKind.IDEAFILE, name)

private fun flagName(name: String) = Alias(AliasKind.FLAGNAME, name)

private fun idea(
    vararg aliases: Alias,
    splitFrom: String? = null,
) = Observation("undercurrent", SubjectKind.IDEA, aliases.toList(), splitFrom)

private const val TEST_ULID_LENGTH = 26

// Each call returns the next 26-digit ULID-shaped value, so a test can tell whether a key was
// minted.
private fun counterMinter(): () -> String {
    var next = 0
    return { (++next).toString().padStart(TEST_ULID_LENGTH, '0') }
}

class AliasResolverTest :
    DescribeSpec({
        describe("the alias resolver") {
            describe("minting a key") {
                it("returns the same key for the same alias, so a key is minted once") {
                    val resolver = AliasResolver(FakeSubjectStore(), counterMinter())
                    val first = resolver.resolve(idea(titled("Cockpit")))

                    resolver.resolve(idea(titled("Cockpit"))) shouldBe first
                }

                it("builds the key from the service, the kind and a 26-character ULID") {
                    val resolver = AliasResolver(FakeSubjectStore())

                    resolver.resolve(idea(titled("Cockpit"))) shouldMatch
                        Regex("undercurrent:idea:[0-9A-HJKMNP-TV-Z]{26}")
                }

                it("refuses an observation with no alias, since nothing could find its key again") {
                    val error =
                        shouldThrow<IllegalArgumentException> {
                            Observation("undercurrent", SubjectKind.IDEA, emptyList())
                        }

                    error.message shouldContain "no alias"
                }

                it(
                    "refuses a service name with a colon, since the colon separates the parts of a key"
                ) {
                    val error =
                        shouldThrow<IllegalArgumentException> {
                            Observation("under:current", SubjectKind.IDEA, listOf(titled("x")))
                        }

                    error.message shouldContain "under:current"
                }

                it("refuses one observation that names two live subjects, and names both keys") {
                    val resolver = AliasResolver(FakeSubjectStore(), counterMinter())
                    val first = resolver.resolve(idea(ideaFile("a.md")))
                    val second = resolver.resolve(idea(ideaFile("b.md")))

                    val error =
                        shouldThrow<AliasConflictException> {
                            resolver.resolve(idea(ideaFile("a.md"), ideaFile("b.md")))
                        }

                    error.message shouldContain first
                    error.message shouldContain second
                }
            }

            describe("a rename") {
                it(
                    "keeps the key when a rename brings a new file name and the old title still matches"
                ) {
                    val resolver = AliasResolver(FakeSubjectStore(), counterMinter())
                    val key = resolver.resolve(idea(ideaFile("old.md"), titled("Cockpit")))

                    resolver.resolve(idea(ideaFile("new.md"), titled("Cockpit"))) shouldBe key
                }

                it("records the new file name as an alias of the kept key") {
                    val store = FakeSubjectStore()
                    val resolver = AliasResolver(store, counterMinter())
                    val key = resolver.resolve(idea(ideaFile("old.md"), titled("Cockpit")))

                    resolver.resolve(idea(ideaFile("new.md"), titled("Cockpit")))

                    store.subjectOf(ideaFile("new.md")) shouldBe key
                }
            }

            describe("a new flag name") {
                it("keeps the key when a flag gets a new name and the idea file still matches") {
                    val resolver = AliasResolver(FakeSubjectStore(), counterMinter())
                    val key =
                        resolver.resolve(idea(ideaFile("cockpit.md"), flagName("cockpit-old")))

                    resolver.resolve(idea(ideaFile("cockpit.md"), flagName("cockpit-new"))) shouldBe
                        key
                }
            }

            describe("a split") {
                it(
                    "keeps the old key for the piece that keeps its alias, and links the new piece to that key"
                ) {
                    val store = FakeSubjectStore()
                    val resolver = AliasResolver(store, counterMinter())
                    val oldKey = resolver.resolve(idea(ideaFile("big.md"), titled("Big")))

                    val keptKey = resolver.resolve(idea(ideaFile("big.md"), titled("Big")))
                    val newKey =
                        resolver.resolve(idea(ideaFile("big-part-two.md"), splitFrom = oldKey))

                    keptKey shouldBe oldKey
                    newKey shouldNotBe oldKey
                    store.changes.last() shouldBe
                        RecordedChange(newKey, ChangeKind.CREATED, mapOf("splitFrom" to oldKey))
                }
            }

            describe("a drop") {
                it("records a drop as a change and never reuses the dropped key") {
                    val store = FakeSubjectStore()
                    val resolver = AliasResolver(store, counterMinter())
                    val dropped = resolver.resolve(idea(ideaFile("gone.md")))

                    resolver.drop(dropped)
                    store.changes.last() shouldBe
                        RecordedChange(dropped, ChangeKind.DROPPED, emptyMap())

                    resolver.resolve(idea(ideaFile("gone.md"))) shouldNotBe dropped
                }

                it("refuses to drop a key that is no longer live") {
                    val resolver = AliasResolver(FakeSubjectStore(), counterMinter())
                    val key = resolver.resolve(idea(ideaFile("once.md")))
                    resolver.drop(key)

                    val error = shouldThrow<IllegalArgumentException> { resolver.drop(key) }

                    error.message shouldContain key
                }
            }
        }
    })
