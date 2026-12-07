package dev.kore.bff

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment.RANDOM_PORT
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository
import org.springframework.test.context.bean.override.mockito.MockitoBean

@SpringBootTest(webEnvironment = RANDOM_PORT)
class HealthTest {
    @MockitoBean private lateinit var clientRegistrationRepository: ClientRegistrationRepository

    @Value("\${local.server.port}") private var port: Int = 0

    @Test
    fun `the context loads with the identity provider mocked and the health probe answers 200`() {
        val response =
            HttpClient.newHttpClient()
                .send(
                    HttpRequest.newBuilder(URI.create("http://localhost:$port/actuator/health"))
                        .GET()
                        .build(),
                    HttpResponse.BodyHandlers.ofString(),
                )
        assertEquals(200, response.statusCode(), response.body())
    }
}
