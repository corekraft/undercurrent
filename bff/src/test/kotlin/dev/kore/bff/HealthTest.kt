package dev.kore.bff

import io.kotest.core.spec.style.DescribeSpec
import io.kotest.matchers.shouldBe
import org.springframework.context.ConfigurableApplicationContext

class HealthTest :
    DescribeSpec({
        lateinit var context: ConfigurableApplicationContext

        beforeSpec { context = startApp() }
        afterSpec { context.close() }

        describe("the health probe") {
            it("answers 200 when the context loads without an identity provider") {
                context.get("/actuator/health").statusCode() shouldBe 200
            }
        }
    })
