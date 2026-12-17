package dev.kore.bff

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.context.ConfigurableApplicationContext

internal fun startApp(vararg properties: String): ConfigurableApplicationContext =
    SpringApplicationBuilder(Application::class.java)
        .properties("spring.jmx.enabled=false", *properties)
        .run("--server.port=0")

internal fun startAppWith(
    beans: Class<*>,
    vararg properties: String,
): ConfigurableApplicationContext =
    SpringApplicationBuilder(Application::class.java, beans)
        .properties("spring.jmx.enabled=false", *properties)
        .run("--server.port=0")

internal fun ConfigurableApplicationContext.port(): Int =
    environment.getProperty("local.server.port")!!.toInt()

internal fun ConfigurableApplicationContext.get(
    path: String,
    cookie: String? = null,
): HttpResponse<String> {
    val request = HttpRequest.newBuilder(URI.create("http://localhost:${port()}$path")).GET()
    if (cookie != null) request.header("Cookie", cookie)
    return HttpClient.newBuilder()
        .followRedirects(HttpClient.Redirect.NEVER)
        .build()
        .send(request.build(), HttpResponse.BodyHandlers.ofString())
}
