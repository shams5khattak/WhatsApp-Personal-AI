package com.whatsapppersonalai.companion.core.network

import com.whatsapppersonalai.companion.BuildConfig
import okhttp3.Interceptor
import okhttp3.Response

class AuthInterceptor(
    private val tokenProvider: suspend () -> String?,
    private val deviceIdProvider: () -> String,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val token = kotlinx.coroutines.runBlocking { tokenProvider() }
        val builder = chain.request().newBuilder()
            .header("Accept", "application/json")
            .header("X-Device-Id", deviceIdProvider())
            .header("X-App-Version", BuildConfig.VERSION_NAME)
        if (!token.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $token")
        }
        return chain.proceed(builder.build())
    }
}
