package dev.kore.bff.platform

import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.web.filter.OncePerRequestFilter

const val POD_HEADER = "X-Kore-Pod"
const val DIGEST_HEADER = "X-Kore-Digest"

class PlatformHeaderFilter(private val facts: PlatformFacts) : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        chain: FilterChain,
    ) {
        response.setHeader(POD_HEADER, facts.pod)
        response.setHeader(DIGEST_HEADER, facts.digest)
        chain.doFilter(request, response)
    }
}
