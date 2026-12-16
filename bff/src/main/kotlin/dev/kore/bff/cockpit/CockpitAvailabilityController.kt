package dev.kore.bff.cockpit

import dev.kore.bff.flags.FlagStates
import java.time.Clock
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.core.env.Environment
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

@Configuration(proxyBeanMethods = false)
class CockpitAvailabilityConfiguration {
    @Bean
    fun cockpitAvailability(environment: Environment): CockpitAvailability =
        CockpitAvailability(
            prometheusUrl = PrometheusAddress.from { environment.getProperty(it) },
            clock = Clock.systemUTC(),
        )
}

@RestController
class CockpitAvailabilityController(
    private val availability: CockpitAvailability,
    private val states: FlagStates,
) {
    @GetMapping(AVAILABILITY_PATH)
    fun read(): ResponseEntity<AvailabilityAnswer> =
        if (AVAILABILITY_FLAG in states.onNames()) {
            ResponseEntity.ok(availability.read())
        } else {
            ResponseEntity.notFound().build()
        }
}
