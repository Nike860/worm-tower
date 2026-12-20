package com.example.graphics

import android.graphics.Color
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Generates high-detail minted collectible meshes with beveled rims, reeded edges,
 * recessed coin fields, and embossed double-sided relief emblems.
 */
object CollectibleMeshFactory {

    private data class ColorRGB(val r: Float, val g: Float, val b: Float)

    private fun rgb(hex: String): ColorRGB {
        val c = Color.parseColor(hex)
        return ColorRGB(Color.red(c) / 255f, Color.green(c) / 255f, Color.blue(c) / 255f)
    }

    /**
     * Upright minted ancient gold coin in the XY plane (faces pointing +Z / -Z, Y is vertical spin axis).
     */
    fun buildMintedCoinMesh(outerRadius: Float = 0.39f): RawMesh {
        val out = ArrayList<Float>(7200)
        val slices = 32
        val twoPi = (PI * 2.0).toFloat()

        val cField = rgb("#b88224")
        val cFieldEdge = rgb("#9c6b19")
        val cRimBevel = rgb("#ffd859")
        val cRimFace = rgb("#ffe578")
        val cRimOuter = rgb("#ffef9c")
        val cReedPeak = rgb("#e6b238")
        val cReedValley = rgb("#8f6116")
        val cEmblemPeak = rgb("#fff09c")
        val cEmblemSlope = rgb("#e2aa34")

        data class RingSample(
            val r: Float,
            val z: Float,
            val nr: Float,
            val nz: Float,
            val col: ColorRGB,
            val reeded: Boolean = false
        )

        val s = outerRadius / 0.39f
        // Continuous radial profile from front center (+Z) around milled rim to back center (-Z)
        val profile = listOf(
            RingSample(0.000f * s, 0.034f * s, 0f, 1f, cField),
            RingSample(0.282f * s, 0.034f * s, 0f, 1f, cFieldEdge),
            RingSample(0.308f * s, 0.058f * s, -0.58f, 0.81f, cRimBevel),
            RingSample(0.358f * s, 0.058f * s, 0.10f, 0.995f, cRimFace),
            RingSample(0.388f * s, 0.042f * s, 0.74f, 0.67f, cRimOuter, reeded = true),
            RingSample(0.390f * s, 0.020f * s, 1f, 0f, cReedPeak, reeded = true),
            RingSample(0.390f * s, -0.020f * s, 1f, 0f, cReedPeak, reeded = true),
            RingSample(0.388f * s, -0.042f * s, 0.74f, -0.67f, cRimOuter, reeded = true),
            RingSample(0.358f * s, -0.058f * s, 0.10f, -0.995f, cRimFace),
            RingSample(0.308f * s, -0.058f * s, -0.58f, -0.81f, cRimBevel),
            RingSample(0.282f * s, -0.034f * s, 0f, -1f, cFieldEdge),
            RingSample(0.000f * s, -0.034f * s, 0f, -1f, cField)
        )

        fun radiusAt(ring: RingSample, j: Int): Float {
            if (!ring.reeded) return ring.r
            return if (j % 2 == 0) ring.r else ring.r * 0.968f
        }

        fun colorAt(ring: RingSample, j: Int): ColorRGB {
            if (!ring.reeded) return ring.col
            return if (j % 2 == 0) ring.col else cReedValley
        }

        // 1. Main coin disc, raised rim collar, bevels, and milled edge
        for (i in 0 until profile.size - 1) {
            val r0 = profile[i]
            val r1 = profile[i + 1]
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                val a0 = (j.toFloat() / slices) * twoPi
                val a1 = (jn.toFloat() / slices) * twoPi
                val s0 = sin(a0); val c0 = cos(a0)
                val s1 = sin(a1); val c1 = cos(a1)

                val rad00 = radiusAt(r0, j); val rad01 = radiusAt(r0, jn)
                val rad10 = radiusAt(r1, j); val rad11 = radiusAt(r1, jn)

                val col00 = colorAt(r0, j); val col01 = colorAt(r0, jn)
                val col10 = colorAt(r1, j); val col11 = colorAt(r1, jn)

                if (r0.r == 0f) {
                    MeshPrimitives.pushTriSmooth(
                        out,
                        0f, 0f, r0.z, 0f, 0f, r0.nz, col00.r, col00.g, col00.b,
                        s0 * rad10, c0 * rad10, r1.z, s0 * r1.nr, c0 * r1.nr, r1.nz, col10.r, col10.g, col10.b,
                        s1 * rad11, c1 * rad11, r1.z, s1 * r1.nr, c1 * r1.nr, r1.nz, col11.r, col11.g, col11.b
                    )
                } else if (r1.r == 0f) {
                    MeshPrimitives.pushTriSmooth(
                        out,
                        s0 * rad00, c0 * rad00, r0.z, s0 * r0.nr, c0 * r0.nr, r0.nz, col00.r, col00.g, col00.b,
                        0f, 0f, r1.z, 0f, 0f, r1.nz, col10.r, col10.g, col10.b,
                        s1 * rad01, c1 * rad01, r0.z, s1 * r0.nr, c1 * r0.nr, r0.nz, col01.r, col01.g, col01.b
                    )
                } else {
                    MeshPrimitives.pushQuadSmoothAuto(
                        out,
                        s0 * rad00, c0 * rad00, r0.z, s0 * r0.nr, c0 * r0.nr, r0.nz, col00.r, col00.g, col00.b,
                        s1 * rad01, c1 * rad01, r0.z, s1 * r0.nr, c1 * r0.nr, r0.nz, col01.r, col01.g, col01.b,
                        s1 * rad11, c1 * rad11, r1.z, s1 * r1.nr, c1 * r1.nr, r1.nz, col11.r, col11.g, col11.b,
                        s0 * rad10, c0 * rad10, r1.z, s0 * r1.nr, c0 * r1.nr, r1.nz, col10.r, col10.g, col10.b
                    )
                }
            }
        }

        // 2. Double-sided embossed inner ring & 4-pointed compass/crown star relief
        for (faceSign in floatArrayOf(1f, -1f)) {
            val zBase = faceSign * 0.031f * s
            val zRingTop = faceSign * 0.050f * s
            val ringSlices = 24
            val rIn0 = 0.210f * s; val rIn1 = 0.222f * s
            val rOut1 = 0.242f * s; val rOut0 = 0.254f * s

            for (j in 0 until ringSlices) {
                val jn = (j + 1) % ringSlices
                val a0 = (j.toFloat() / ringSlices) * twoPi
                val a1 = (jn.toFloat() / ringSlices) * twoPi
                val s0 = sin(a0); val c0 = cos(a0)
                val s1 = sin(a1); val c1 = cos(a1)

                // Inner slope
                MeshPrimitives.pushQuadSmoothAuto(
                    out,
                    s0 * rIn0, c0 * rIn0, zBase, -s0 * 0.65f, -c0 * 0.65f, faceSign * 0.76f, cEmblemSlope.r, cEmblemSlope.g, cEmblemSlope.b,
                    s1 * rIn0, c1 * rIn0, zBase, -s1 * 0.65f, -c1 * 0.65f, faceSign * 0.76f, cEmblemSlope.r, cEmblemSlope.g, cEmblemSlope.b,
                    s1 * rIn1, c1 * rIn1, zRingTop, -s1 * 0.35f, -c1 * 0.35f, faceSign * 0.94f, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b,
                    s0 * rIn1, c0 * rIn1, zRingTop, -s0 * 0.35f, -c0 * 0.35f, faceSign * 0.94f, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b
                )
                // Flat stamped crest
                MeshPrimitives.pushQuadSmoothAuto(
                    out,
                    s0 * rIn1, c0 * rIn1, zRingTop, 0f, 0f, faceSign, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b,
                    s1 * rIn1, c1 * rIn1, zRingTop, 0f, 0f, faceSign, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b,
                    s1 * rOut1, c1 * rOut1, zRingTop, 0f, 0f, faceSign, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b,
                    s0 * rOut1, c0 * rOut1, zRingTop, 0f, 0f, faceSign, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b
                )
                // Outer slope
                MeshPrimitives.pushQuadSmoothAuto(
                    out,
                    s0 * rOut1, c0 * rOut1, zRingTop, s0 * 0.35f, c0 * 0.35f, faceSign * 0.94f, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b,
                    s1 * rOut1, c1 * rOut1, zRingTop, s1 * 0.35f, c1 * 0.35f, faceSign * 0.94f, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b,
                    s1 * rOut0, c1 * rOut0, zBase, s1 * 0.65f, c1 * 0.65f, faceSign * 0.76f, cEmblemSlope.r, cEmblemSlope.g, cEmblemSlope.b,
                    s0 * rOut0, c0 * rOut0, zBase, s0 * 0.65f, c0 * 0.65f, faceSign * 0.76f, cEmblemSlope.r, cEmblemSlope.g, cEmblemSlope.b
                )
            }

            // Embossed 4-pointed compass star + central peak
            val starPts = 8
            val zCenterPeak = faceSign * 0.062f * s
            val zStarTip = faceSign * 0.044f * s
            for (k in 0 until starPts) {
                val kn = (k + 1) % starPts
                val a0 = (k.toFloat() / starPts) * twoPi
                val a1 = (kn.toFloat() / starPts) * twoPi
                val rad0 = (if (k % 2 == 0) 0.195f else 0.068f) * s
                val rad1 = (if (kn % 2 == 0) 0.195f else 0.068f) * s
                val z0 = if (k % 2 == 0) zStarTip else zBase
                val z1 = if (kn % 2 == 0) zStarTip else zBase

                val ax = 0f; val ay = 0f; val az = zCenterPeak
                val bx = sin(a0) * rad0; val by = cos(a0) * rad0; val bz = z0
                val cx = sin(a1) * rad1; val cy = cos(a1) * rad1; val cz = z1

                val ux = bx - ax; val uy = by - ay; val uz = bz - az
                val vx = cx - ax; val vy = cy - ay; val vz = cz - az
                var nx = uy * vz - uz * vy
                var ny = uz * vx - ux * vz
                var nz = ux * vy - uy * vx
                if (nz * faceSign < 0f) {
                    nx = -nx; ny = -ny; nz = -nz
                }
                val nLen = sqrt(nx * nx + ny * ny + nz * nz).coerceAtLeast(1e-5f)
                nx /= nLen; ny /= nLen; nz /= nLen

                MeshPrimitives.pushTriSmooth(
                    out,
                    ax, ay, az, 0f, 0f, faceSign, cEmblemPeak.r, cEmblemPeak.g, cEmblemPeak.b,
                    bx, by, bz, nx, ny, nz, cEmblemSlope.r, cEmblemSlope.g, cEmblemSlope.b,
                    cx, cy, cz, nx, ny, nz, cEmblemSlope.r, cEmblemSlope.g, cEmblemSlope.b
                )
            }
        }

        return RawMesh(out.toFloatArray())
    }
}
