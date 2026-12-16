package dev.kore.bff.flags

import java.nio.file.Path
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration

@Configuration(proxyBeanMethods = false)
class FlagConfiguration {
    @Bean
    fun flagManifest(): FlagManifest {
        val text =
            javaClass.getResourceAsStream(MANIFEST)?.use { it.readBytes().decodeToString() }
                ?: error(
                    "flags.yaml is not on the classpath; the BFF build copies it from the repository root"
                )
        return FlagManifest.parse(text)
    }

    @Bean fun flagStates(): FlagStates = FlagStates.fromFile(Path.of(FlagStates.STATE_FILE))

    private companion object {
        const val MANIFEST = "/flags.yaml"
    }
}
