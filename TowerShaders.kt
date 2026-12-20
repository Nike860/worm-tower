package com.example.graphics

import android.opengl.GLES30
import android.util.Log

object ShaderUtils {
    private const val TAG = "WormTowerShader"

    fun compileProgram(vertSrc: String, fragSrc: String): Int {
        val vs = compileShader(GLES30.GL_VERTEX_SHADER, vertSrc)
        val fs = compileShader(GLES30.GL_FRAGMENT_SHADER, fragSrc)
        val prog = GLES30.glCreateProgram()
        GLES30.glAttachShader(prog, vs)
        GLES30.glAttachShader(prog, fs)
        GLES30.glLinkProgram(prog)
        val status = IntArray(1)
        GLES30.glGetProgramiv(prog, GLES30.GL_LINK_STATUS, status, 0)
        if (status[0] == 0) {
            val log = GLES30.glGetProgramInfoLog(prog)
            Log.e(TAG, "Program link failed: $log")
        }
        GLES30.glDeleteShader(vs)
        GLES30.glDeleteShader(fs)
        return prog
    }

    private fun compileShader(type: Int, src: String): Int {
        val shader = GLES30.glCreateShader(type)
        GLES30.glShaderSource(shader, src)
        GLES30.glCompileShader(shader)
        val status = IntArray(1)
        GLES30.glGetShaderiv(shader, GLES30.GL_COMPILE_STATUS, status, 0)
        if (status[0] == 0) {
            val log = GLES30.glGetShaderInfoLog(shader)
            Log.e(TAG, "Shader compile failed ($type): $log")
        }
        return shader
    }
}

class LitDioramaProgram {
    private val vert = """
        #version 300 es
        precision highp float;
        layout(location = 0) in vec3 aPos;
        layout(location = 1) in vec3 aNormal;
        layout(location = 2) in vec3 aColor;

        uniform mat4 uMVP;
        uniform mat4 uModel;
        uniform vec3 uCamPos;

        out vec3 vWorldPos;
        out vec3 vNormal;
        out vec3 vColor;
        out float vFogDist;

        void main() {
            vec4 wp = uModel * vec4(aPos, 1.0);
            vWorldPos = wp.xyz;
            mat3 m3 = mat3(uModel);
            mat3 adj = mat3(
                cross(m3[1], m3[2]),
                cross(m3[2], m3[0]),
                cross(m3[0], m3[1])
            );
            vNormal = normalize(adj * aNormal);
            vColor = aColor;
            vFogDist = length(uCamPos - wp.xyz);
            gl_Position = uMVP * vec4(aPos, 1.0);
        }
    """.trimIndent()

    private val frag = """
        #version 300 es
        precision highp float;

        in vec3 vWorldPos;
        in vec3 vNormal;
        in vec3 vColor;
        in float vFogDist;

        uniform vec3 uSunDir;
        uniform vec3 uRimDir;
        uniform vec3 uCamPos;
        uniform vec3 uTint;
        uniform float uRimStrength;
        uniform float uEmissiveBoost;
        uniform float uAlpha;

        out vec4 fragColor;

        float fastHash3(vec3 p) {
            p = fract(p * vec3(0.1031, 0.1030, 0.0973));
            p += dot(p, p.yxz + 33.33);
            return fract((p.x + p.y) * p.z);
        }

        void main() {
            vec3 n = normalize(vNormal);
            vec3 v = normalize(uCamPos - vWorldPos);

            // Layered sedimentary sandstone strata + fine mineral grain
            float strata = sin(vWorldPos.y * 4.6 + sin(vWorldPos.x * 0.9 + vWorldPos.z * 0.9) * 1.4) * 0.032;
            float grain = fastHash3(floor(vWorldPos * 22.0)) * 0.055 - 0.0275;
            vec3 albedo = clamp(vColor * uTint + vec3(strata + grain), 0.0, 1.0);

            // Warm golden-hour sun key light
            vec3 sunDirN = normalize(uSunDir);
            float ndotl = max(dot(n, sunDirN), 0.0);
            vec3 sunColor = vec3(1.0, 0.78, 0.45) * 1.45 * ndotl;

            // Cool slate-blue sky / warm ground hemisphere ambient fill
            float hemi = n.y * 0.5 + 0.5;
            vec3 skyAmb = vec3(0.24, 0.32, 0.42);
            vec3 groundAmb = vec3(0.32, 0.24, 0.17);
            vec3 ambient = mix(groundAmb, skyAmb, hemi) * 0.72;

            // Warm backlight rim + fast cubic-ish Fresnel silhouette edge pop
            float backRim = max(dot(n, normalize(uRimDir)), 0.0);
            float om = 1.0 - clamp(dot(n, v), 0.0, 1.0);
            float fresnel = om * om * (0.4 + 0.6 * om);
            vec3 rimLight = vec3(1.0, 0.85, 0.54) * (backRim * 0.42 + fresnel * uRimStrength);

            // Fast metallic specular glint (only active on metallic/chitin materials where uRimStrength > 0.55)
            vec3 halfVec = normalize(sunDirN + v);
            float ndoth = max(dot(n, halfVec), 0.0);
            float s2 = ndoth * ndoth;
            float s4 = s2 * s2;
            float spec = s4 * s4 * s4 * max(uRimStrength - 0.55, 0.0) * 2.1;

            vec3 lit = albedo * (ambient + sunColor) + rimLight + vec3(1.0, 0.92, 0.66) * spec + albedo * uEmissiveBoost;

            // Golden-amber horizon fog (no exp/pow)
            float f = vFogDist * 0.0125;
            float fogFactor = clamp(f * f * 0.85, 0.0, 0.85);
            vec3 fogColor = vec3(0.78, 0.61, 0.38);
            vec3 finalCol = mix(lit, fogColor, fogFactor);

            // Fast Filmic tone curve
            finalCol = finalCol / (finalCol + vec3(0.85));

            fragColor = vec4(finalCol, uAlpha);
        }
    """.trimIndent()

    val program = ShaderUtils.compileProgram(vert, frag)
    val uMVP = GLES30.glGetUniformLocation(program, "uMVP")
    val uModel = GLES30.glGetUniformLocation(program, "uModel")
    val uCamPos = GLES30.glGetUniformLocation(program, "uCamPos")
    val uSunDir = GLES30.glGetUniformLocation(program, "uSunDir")
    val uRimDir = GLES30.glGetUniformLocation(program, "uRimDir")
    val uTint = GLES30.glGetUniformLocation(program, "uTint")
    val uRimStrength = GLES30.glGetUniformLocation(program, "uRimStrength")
    val uEmissiveBoost = GLES30.glGetUniformLocation(program, "uEmissiveBoost")
    val uAlpha = GLES30.glGetUniformLocation(program, "uAlpha")
}

class EmissiveProgram {
    private val vert = """
        #version 300 es
        precision highp float;
        layout(location = 0) in vec3 aPos;
        layout(location = 1) in vec3 aNormal;
        layout(location = 2) in vec3 aColor;

        uniform mat4 uMVP;
        out vec3 vColor;
        out vec3 vLocalPos;

        void main() {
            vColor = aColor;
            vLocalPos = aPos;
            gl_Position = uMVP * vec4(aPos, 1.0);
        }
    """.trimIndent()

    private val frag = """
        #version 300 es
        precision highp float;

        in vec3 vColor;
        in vec3 vLocalPos;
        uniform vec3 uColorOverride;
        uniform float uIntensity;
        uniform float uAlpha;
        uniform float uTime;
        uniform float uMagmaNoise;

        out vec4 fragColor;

        void main() {
            vec3 col = vColor * uColorOverride * uIntensity;
            if (uMagmaNoise > 0.5) {
                float wave = sin(vLocalPos.x * 7.0 + uTime * 5.0) * cos(vLocalPos.y * 7.0 - uTime * 4.0);
                float heat = 0.5 + 0.5 * wave;
                vec3 crust = vec3(0.45, 0.06, 0.0);
                vec3 core = vec3(1.5, 0.65, 0.12);
                col = mix(crust, core, heat) * uIntensity;
            }
            fragColor = vec4(col, uAlpha);
        }
    """.trimIndent()

    val program = ShaderUtils.compileProgram(vert, frag)
    val uMVP = GLES30.glGetUniformLocation(program, "uMVP")
    val uColorOverride = GLES30.glGetUniformLocation(program, "uColorOverride")
    val uIntensity = GLES30.glGetUniformLocation(program, "uIntensity")
    val uAlpha = GLES30.glGetUniformLocation(program, "uAlpha")
    val uTime = GLES30.glGetUniformLocation(program, "uTime")
    val uMagmaNoise = GLES30.glGetUniformLocation(program, "uMagmaNoise")
}

class SkyDomeProgram {
    private val vert = """
        #version 300 es
        precision highp float;
        layout(location = 0) in vec3 aPos;
        uniform mat4 uMVP;
        out vec3 vDir;
        void main() {
            vDir = normalize(aPos);
            gl_Position = uMVP * vec4(aPos, 1.0);
        }
    """.trimIndent()

    private val frag = """
        #version 300 es
        precision highp float;
        in vec3 vDir;
        out vec4 fragColor;
        void main() {
            vec3 zenith = vec3(0.22, 0.32, 0.41);
            vec3 horizon = vec3(0.90, 0.71, 0.44);
            vec3 sunGlow = vec3(1.0, 0.85, 0.55);
            vec3 sunDir = normalize(vec3(0.76, 0.28, 0.56));
            float h = clamp(vDir.y * 0.9 + 0.16, 0.0, 1.0);
            float hCurve = sqrt(h) * 0.65 + h * 0.35;
            vec3 col = mix(horizon, zenith, hCurve);
            float sun = max(dot(normalize(vDir), sunDir), 0.0);
            float sun2 = sun * sun;
            float sun4 = sun2 * sun2;
            float sun8 = sun4 * sun4 * sun;
            col += sunGlow * sun8 * 0.95;
            col += sunGlow * (sun2 * 0.26);
            fragColor = vec4(col, 1.0);
        }
    """.trimIndent()

    val program = ShaderUtils.compileProgram(vert, frag)
    val uMVP = GLES30.glGetUniformLocation(program, "uMVP")
}

class CloudSeaProgram {
    private val vert = """
        #version 300 es
        precision highp float;
        layout(location = 0) in vec3 aPos;
        uniform mat4 uMVP;
        out vec2 vWorldXZ;
        void main() {
            vWorldXZ = aPos.xz;
            gl_Position = uMVP * vec4(aPos, 1.0);
        }
    """.trimIndent()

    private val frag = """
        #version 300 es
        precision highp float;
        in vec2 vWorldXZ;
        uniform float uTime;
        out vec4 fragColor;

        float hash(vec2 p) {
            vec3 p3 = fract(vec3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
        }
        float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
                mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
                f.y
            );
        }
        float fbm2(vec2 p) {
            return 0.65 * noise(p) + 0.35 * noise(p * 2.15 + vec2(3.1, 1.7));
        }
        void main() {
            float dist = length(vWorldXZ);
            vec2 uv = vWorldXZ * 0.055;
            float ang = uTime * 0.032;
            float c = cos(ang);
            float s = sin(ang);
            uv = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);
            float n1 = fbm2(uv + vec2(uTime * 0.04, -uTime * 0.025));
            float n2 = fbm2(uv * 1.6 - vec2(uTime * 0.05, uTime * 0.03) + n1 * 0.9);
            float cloud = smoothstep(0.24, 0.78, n2);
            vec3 cDeep = vec3(0.26, 0.31, 0.36);
            vec3 cCool = vec3(0.47, 0.55, 0.61);
            vec3 cWarm = vec3(0.97, 0.84, 0.60);
            vec3 col = mix(cDeep, cCool, smoothstep(0.15, 0.55, n1));
            col = mix(col, cWarm, cloud * 0.94);
            float edgeFade = 1.0 - smoothstep(82.0, 128.0, dist);
            fragColor = vec4(col, clamp(0.84 + cloud * 0.14, 0.0, 0.98) * edgeFade);
        }
    """.trimIndent()

    val program = ShaderUtils.compileProgram(vert, frag)
    val uMVP = GLES30.glGetUniformLocation(program, "uMVP")
    val uTime = GLES30.glGetUniformLocation(program, "uTime")
}
