package dev.kore.bff.cockpit

import tools.jackson.databind.JsonNode

object SchemaCheck {
    fun check(json: JsonNode): List<String> = Layout().apply { snapshot(json) }.errors
}

private val topLevelFields =
    listOf("schemaVersion", "observedAt", "generatedAt", "services", "plans", "changes")
private val serviceFields = listOf("name", "ideas", "features", "uptime")
private val mandateFields =
    listOf(
        "name",
        "label",
        "tickets",
        "openPulls",
        "oldestOpenPullHours",
        "lastMergedAt",
    )
private val productFields = listOf("slug", "name", "domains", "lane")
private val laneFields = listOf("working", "blocked", "spendTodayUsd", "asOf")
private val releaseFields = listOf("nonprodCommit", "mainHead", "behind")
private val ideaFields =
    listOf(
        "title",
        "flag",
        "stage",
        "state",
        "blocked",
        "moneyAsk",
        "asOf",
        "subjectKey",
        "lastChange",
        "goal",
        "aliases",
        "fileGone",
        "replaces",
    )
private val featureFields =
    listOf("name", "group", "cells", "asOf", "subjectKey", "lastChange", "aliases")
private val cellFields = listOf("cell", "since", "reason")
private val uptimeFields = listOf("state", "lastRecord", "strip", "worstDay", "deploys", "asOf")

private val ideaStages = setOf("refine", "approved", "building", "merged", "outcome")
private val ideaStates =
    setOf("queued", "building", "merged-unproven", "worked", "did-not-work", "unclear")
private val cellStates = setOf("blank", "off", "ready", "active", "not-proven")
private val cellReasons = setOf("test failed", "test unclear")
private val uptimeStates = setOf("up", "down", "unknown", "not-measured")

private class Layout {
    val errors = mutableListOf<String>()

    fun snapshot(json: JsonNode) {
        if (!fields(json, "snapshot", topLevelFields, optional = listOf("mandates", "products"))) {
            return
        }
        json.get("schemaVersion")?.let {
            if (!(it.isInt && it.intValue() == 1)) {
                errors += "snapshot.schemaVersion is $it. It must be the integer 1."
            }
        }
        each(json.get("services"), "snapshot.services") { node, path -> service(node, path) }
        each(json.get("mandates"), "snapshot.mandates") { node, path -> mandate(node, path) }
        each(json.get("products"), "snapshot.products") { node, path ->
            if (fields(node, path, productFields)) {
                node
                    .get("lane")
                    ?.takeUnless { it.isNull }
                    ?.let { fields(it, "$path.lane", laneFields) }
            }
        }
    }

    private fun mandate(
        node: JsonNode,
        path: String,
    ) {
        if (!fields(node, path, mandateFields, optional = listOf("release"))) return
        node.get("tickets")?.let { fields(it, "$path.tickets", listOf("closed", "total")) }
        node.get("release")?.let { fields(it, "$path.release", releaseFields) }
    }

    private fun service(
        node: JsonNode,
        path: String,
    ) {
        if (!fields(node, path, serviceFields, optional = listOf("domain"))) return
        each(node.get("ideas"), "$path.ideas") { item, itemPath -> idea(item, itemPath) }
        each(node.get("features"), "$path.features") { item, itemPath -> feature(item, itemPath) }
        eachEnv(node.get("uptime"), "$path.uptime") { item, itemPath -> uptime(item, itemPath) }
    }

    private fun idea(
        node: JsonNode,
        path: String,
    ) {
        if (!fields(node, path, ideaFields)) return
        word(node.get("stage"), "$path.stage", ideaStages)
        word(node.get("state"), "$path.state", ideaStates)
    }

    private fun feature(
        node: JsonNode,
        path: String,
    ) {
        if (!fields(node, path, featureFields)) return
        eachEnv(node.get("cells"), "$path.cells") { item, itemPath -> cell(item, itemPath) }
    }

    private fun cell(
        node: JsonNode,
        path: String,
    ) {
        if (!fields(node, path, cellFields)) return
        word(node.get("cell"), "$path.cell", cellStates)
        word(node.get("reason"), "$path.reason", cellReasons, nullable = true)
    }

    private fun uptime(
        node: JsonNode,
        path: String,
    ) {
        if (!fields(node, path, uptimeFields)) return
        word(node.get("state"), "$path.state", uptimeStates)
    }

    private fun fields(
        node: JsonNode?,
        path: String,
        known: List<String>,
        optional: List<String> = emptyList(),
    ): Boolean {
        if (node == null || !node.isObject) {
            errors += "$path must be a JSON object."
            return false
        }
        known
            .filterNot { it in optional }
            .filterNot { node.has(it) }
            .forEach {
                errors += "$path is missing the required field `$it`."
            }
        val names = known + optional
        node
            .properties()
            .map { it.key }
            .filterNot { it in names }
            .forEach {
                errors +=
                    "$path has an unknown field `$it`. The layout allows: ${names.joinToString()}."
            }
        return true
    }

    private fun each(
        node: JsonNode?,
        path: String,
        check: (JsonNode, String) -> Unit,
    ) {
        if (node == null) return
        if (!node.isArray) {
            errors += "$path must be an array."
            return
        }
        node.forEachIndexed { index, item -> check(item, "$path[$index]") }
    }

    private fun eachEnv(
        node: JsonNode?,
        path: String,
        check: (JsonNode, String) -> Unit,
    ) {
        if (node == null) return
        if (!node.isObject) {
            errors += "$path must be an object keyed by environment."
            return
        }
        node.properties().forEach { (env, value) -> check(value, "$path.$env") }
    }

    private fun word(
        node: JsonNode?,
        path: String,
        allowed: Set<String>,
        nullable: Boolean = false,
    ) {
        if (node == null) return
        if (node.isNull) {
            if (!nullable) {
                errors += "$path must not be null. Use one of: ${allowed.joinToString()}."
            }
            return
        }
        if (!node.isString || node.stringValue() !in allowed) {
            errors += "$path is $node. Use one of: ${allowed.joinToString()}."
        }
    }
}
