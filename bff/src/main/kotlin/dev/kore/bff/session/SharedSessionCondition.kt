package dev.kore.bff.session

import org.springframework.context.annotation.Condition
import org.springframework.context.annotation.ConditionContext
import org.springframework.core.type.AnnotatedTypeMetadata

class SharedSessionCondition : Condition {
    override fun matches(
        context: ConditionContext,
        metadata: AnnotatedTypeMetadata,
    ): Boolean = SessionStoreSettings.sharedSessionEnabled { context.environment.getProperty(it) }
}
