package dev.kore.bff.signin

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import dev.kore.bff.startApp
import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import jakarta.servlet.Filter
import org.slf4j.LoggerFactory
import org.springframework.context.ConfigurableApplicationContext
import org.springframework.mock.web.MockHttpSession
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken
import org.springframework.security.core.authority.SimpleGrantedAuthority
import org.springframework.security.core.context.SecurityContextImpl
import org.springframework.security.web.context.HttpSessionSecurityContextRepository
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.DefaultMockMvcBuilder
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import org.springframework.web.context.WebApplicationContext

class WhoamiSignedInTest :
    DescribeSpec({
        val subject = "probe-subject-7f3a"
        val sessionId = "probe-session-5c9e1d"

        lateinit var context: ConfigurableApplicationContext

        beforeSpec {
            context =
                startApp(
                    "GOLDEN_PATH_SIGNIN=true",
                    "OIDC_ISSUER_URI=${FakeIssuer.uri}",
                    "OIDC_CLIENT_ID=golden-path",
                    "OIDC_CLIENT_SECRET=test-only-secret-value",
                    "spring.datasource.url=jdbc:h2:mem:whoami;DB_CLOSE_DELAY=-1",
                    "spring.datasource.username=sa",
                    "spring.datasource.password=test-only-password-value",
                )
        }
        afterSpec { context.close() }

        val mockMvc: MockMvc by lazy {
            MockMvcBuilders.webAppContextSetup(context as WebApplicationContext)
                .addFilters<DefaultMockMvcBuilder>(
                    context.getBean("springSecurityFilterChain", Filter::class.java)
                )
                .build()
        }

        fun signedInSession(): MockHttpSession {
            val authentication =
                UsernamePasswordAuthenticationToken(
                    subject,
                    null,
                    listOf(SimpleGrantedAuthority("ROLE_USER")),
                )
            return MockHttpSession(null, sessionId).apply {
                setAttribute(
                    HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                    SecurityContextImpl(authentication),
                )
            }
        }

        describe("the whoami route for a signed-in session") {
            it("answers 200 with the fixed body, with no token, claim, name or session id") {
                val response =
                    mockMvc
                        .perform(get("/api/whoami").session(signedInSession()))
                        .andReturn()
                        .response
                response.status shouldBe 200
                response.contentAsString shouldBe """{"signedIn":true}"""
            }

            it("logs neither the subject nor the session id when it answers a signed-in session") {
                val session = signedInSession()
                val root = LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME) as Logger
                val appender = ListAppender<ILoggingEvent>().apply { start() }
                root.addAppender(appender)
                try {
                    mockMvc.perform(get("/api/whoami").session(session))
                } finally {
                    root.detachAppender(appender)
                }
                val logged = appender.list.map { it.formattedMessage }
                logged.any { it.contains(subject) } shouldBe false
                logged.any { it.contains(session.id) } shouldBe false
            }
        }
    })
