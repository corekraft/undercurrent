package dev.kore.bff.signin

import org.springframework.context.annotation.Conditional
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@Conditional(SigninEnabledCondition::class)
class WhoamiController {
    @GetMapping("/api/whoami")
    fun whoami(): WhoamiResponse = WhoamiResponse(signedIn = true)
}

data class WhoamiResponse(val signedIn: Boolean)
