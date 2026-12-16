import java.nio.file.Files
import java.nio.file.attribute.PosixFilePermissions
import java.security.MessageDigest
import java.time.Instant

plugins {
    id("org.jetbrains.kotlin.jvm") version "2.4.21"
    id("org.jetbrains.kotlin.plugin.spring") version "2.4.21"
    id("org.springframework.boot") version "4.1.2"
    id("com.google.cloud.tools.jib") version "3.5.4"
    id("com.diffplug.spotless") version "8.12.0"
    id("dev.detekt") version "2.0.0-alpha.7"
}

repositories {
    mavenCentral()
}

spotless {
    kotlin {
        ktlint("1.8.0")
        ktfmt("0.64").kotlinlangStyle()
    }
}


dependencies {
    implementation(platform(org.springframework.boot.gradle.plugin.SpringBootPlugin.BOM_COORDINATES))
    implementation("org.springframework.boot:spring-boot-starter-web")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.jetbrains.kotlin:kotlin-reflect")
    implementation("org.springframework.boot:spring-boot-starter-security:4.1.2")
    implementation("org.springframework.boot:spring-boot-starter-oauth2-client:4.1.2")
    implementation("org.springframework.boot:spring-boot-starter-jdbc:4.1.2")
    implementation("org.springframework.boot:spring-boot-starter-session-jdbc:4.1.2")
    implementation("org.flywaydb:flyway-core:12.4.0")
    implementation("org.flywaydb:flyway-database-postgresql:12.4.0")
    implementation("org.postgresql:postgresql:42.7.14")
    implementation("org.jdbi:jdbi3-core:3.55.0")
    testImplementation("org.springframework.boot:spring-boot-starter-test:4.1.2") {
        exclude(group = "org.mockito")
    }
    testImplementation("io.mockk:mockk:1.14.13")
    testImplementation("io.kotest:kotest-runner-junit5:6.2.7")
    testImplementation("io.kotest:kotest-assertions-core:6.2.7")
    testImplementation("org.testcontainers:testcontainers-postgresql:2.0.5")
    testImplementation("com.squareup.okhttp3:okhttp:5.5.1")
    testImplementation("com.squareup.okhttp3:okhttp-sse:5.5.1")
}

tasks.test {
    useJUnitPlatform()
    testLogging {
        events("passed", "skipped", "failed")
    }
}

detekt {
    buildUponDefaultConfig = true
}

tasks.named("check") { dependsOn("detektMain", "detektTest") }

tasks.processResources {
    from("../migrations") { into("db/migration") }
    from("..") { include("flags.yaml") }
}

tasks.register<JavaExec>("migrate") {
    mainClass.set("dev.kore.bff.migration.MigrateKt")
    classpath = sourceSets["main"].runtimeClasspath
}

val graalvmBase =
    "ghcr.io/graalvm/jdk-community:25.0.2-ol9@sha256:3a9d4b5ef050893a6bfd683ecff0b0de3da3b89d40fda513c9acf9932dec0d9d"
val otelAgentVersion = "2.33.1"
val otelAgentSha256 =
    "e43a270df53c6f423e0ab157be9c27ccc01d5dc3232e162fe54777573db2f149"

val imageFileTime = "1970-01-01T00:00:01Z"

fun normaliseFileTimes(dir: File) {
    val millis = Instant.parse(imageFileTime).toEpochMilli()
    dir.walkTopDown().filter { it.isFile }.forEach { it.setLastModified(millis) }
}

val otelAgentJar = layout.buildDirectory.file("agent/opentelemetry-javaagent.jar")
val imageStage = layout.buildDirectory.dir("image")

val fetchOtelAgent by tasks.registering {
    outputs.file(otelAgentJar)
    doLast {
        val target = otelAgentJar.get().asFile
        target.parentFile.mkdirs()
        val url =
            "https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/download/" +
                "v$otelAgentVersion/opentelemetry-javaagent.jar"
        uri(url).toURL().openStream().use { input -> target.outputStream().use { input.copyTo(it) } }
        val actual =
            MessageDigest.getInstance("SHA-256").digest(target.readBytes())
                .joinToString("") { "%02x".format(it) }
        check(actual == otelAgentSha256) {
            target.delete()
            "opentelemetry-javaagent.jar $otelAgentVersion has SHA-256 $actual, expected $otelAgentSha256"
        }
    }
}

tasks.jar {
    archiveFileName = "app.jar"
}

val stageApp by tasks.registering(Copy::class) {
    dependsOn(tasks.jar, fetchOtelAgent)
    into(imageStage)
    from(tasks.jar) { into("app") }
    from(configurations.runtimeClasspath) { into("app/libs") }
    from(otelAgentJar) { into("app/otel") }
    doLast { normaliseFileTimes(imageStage.get().dir("app").asFile) }
}

val appMount = imageStage.get().dir("app").asFile
val classPath =
    (listOf("/app/app.jar") + configurations.runtimeClasspath.get().files.map { "/app/libs/${it.name}" }.sorted())
        .joinToString(":")
val agentFlag = "-javaagent:/app/otel/opentelemetry-javaagent.jar"

fun dockerJava(vararg javaArgs: String) =
    listOf(
        "docker", "run", "--rm", "--user", "65532",
        "--volume", "$appMount:/app",
        graalvmBase,
        "java", agentFlag,
    ) + javaArgs

val aotTraining by tasks.registering(Exec::class) {
    dependsOn(stageApp)
    val aotDir = imageStage.get().dir("app/aot").asFile
    doFirst {
        aotDir.mkdirs()
        Files.setPosixFilePermissions(aotDir.toPath(), PosixFilePermissions.fromString("rwxrwxrwx"))
    }
    commandLine(
        dockerJava(
            "-Dotel.javaagent.enabled=false",
            "-XX:AOTCacheOutput=/app/aot/app.aot",
            "-Dspring.context.exit=onRefresh",
            "-Dotel.sdk.disabled=true",
            "-cp", classPath,
            "dev.kore.bff.ApplicationKt",
        ),
    )
}

val aotVerify by tasks.registering(Exec::class) {
    dependsOn(aotTraining)
    doFirst {
        check(File(appMount, "aot/app.aot").isFile) { "the training run wrote no AOT cache at build/image/app/aot/app.aot" }
    }
    commandLine(
        dockerJava(
            "-XX:AOTCache=/app/aot/app.aot",
            "-XX:AOTMode=on",
            "-Dspring.context.exit=onRefresh",
            "-Dotel.sdk.disabled=true",
            "-cp", classPath,
            "dev.kore.bff.ApplicationKt",
        ),
    )
}

val extraStage = layout.buildDirectory.dir("extra")
val stageExtras by tasks.registering(Copy::class) {
    dependsOn(aotVerify)
    into(extraStage)
    from(imageStage.map { it.file("app/app.jar") })
    from(imageStage.map { it.dir("app/otel") }) { into("otel") }
    from(imageStage.map { it.dir("app/aot") }) { into("aot") }
    doLast { normaliseFileTimes(extraStage.get().asFile) }
}

jib {
    from {
        image = graalvmBase
    }
    container {
        mainClass = "dev.kore.bff.ApplicationKt"
        user = "65532"
        filesModificationTime = imageFileTime
        ports = listOf("8080")
        labels.set(mapOf("org.opencontainers.image.source" to "https://github.com/corekraft/undercurrent"))
        entrypoint = listOf(
            "java",
            "-javaagent:/app/otel/opentelemetry-javaagent.jar",
            "-XX:AOTCache=/app/aot/app.aot",
            "-cp", classPath,
            "dev.kore.bff.ApplicationKt",
        )
    }
    extraDirectories {
        paths {
            path {
                setFrom(extraStage.get().asFile)
                into = "/app"
            }
        }
    }
}

tasks.named("jib") { dependsOn(stageExtras) }
tasks.named("jibDockerBuild") { dependsOn(stageExtras) }
