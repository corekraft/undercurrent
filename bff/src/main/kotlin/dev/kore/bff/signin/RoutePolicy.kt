package dev.kore.bff.signin

object RoutePolicy {
    val publicPatterns: List<String> =
        listOf(
            "/actuator/health",
            "/actuator/health/**",
            "/login",
            "/oauth2/**",
            "/login/oauth2/**",
            "/api/tiles",
            "/api/events",
        )
}
