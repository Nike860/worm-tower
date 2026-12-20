package com.example.graphics

import android.graphics.Color
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Procedural smooth-shaded organic mesh generator for the colossal chitinous Leviathan Worm.
 * All meshes use local space: +Z = forward (toward head/prey), +Y = dorsal up, +X = lateral,
 * with strictly outward CCW winding for GL_CULL_FACE.
 */
object WormMeshFactory {

    private data class ColorRGB(val r: Float, val g: Float, val b: Float)

    private fun rgb(hex: String): ColorRGB {
        val c = Color.parseColor(hex)
        return ColorRGB(Color.red(c) / 255f, Color.green(c) / 255f, Color.blue(c) / 255f)
    }

    private fun lerp(a: Float, b: Float, t: Float): Float = a + (b - a) * t

    private fun lerpColor(a: ColorRGB, b: ColorRGB, t: Float): ColorRGB {
        val k = t.coerceIn(0f, 1f)
        return ColorRGB(lerp(a.r, b.r, k), lerp(a.g, b.g, k), lerp(a.b, b.b, k))
    }

    private fun evalQuadBezier(
        p0: Float, p1: Float, p2: Float, t: Float
    ): Float {
        val u = 1f - t
        return u * u * p0 + 2f * u * t * p1 + t * t * p2
    }

    /**
     * Emits a smooth-shaded closed radial loft from a (rings x slices) vertex grid,
     * computing area-weighted smooth normals wrapped cleanly across slice seams.
     */
    private fun emitSmoothLoftedGrid(
        out: MutableList<Float>,
        rings: Int,
        slices: Int,
        px: Array<FloatArray>,
        py: Array<FloatArray>,
        pz: Array<FloatArray>,
        cx: FloatArray,
        cy: FloatArray,
        cz: FloatArray,
        cr: Array<FloatArray>,
        cg: Array<FloatArray>,
        cb: Array<FloatArray>,
        capBack: Boolean = false,
        capFront: Boolean = false,
        invertNormals: Boolean = false
    ) {
        val nx = Array(rings) { FloatArray(slices) }
        val ny = Array(rings) { FloatArray(slices) }
        val nz = Array(rings) { FloatArray(slices) }

        fun accumFace(
            i0: Int, j0: Int,
            i1: Int, j1: Int,
            i2: Int, j2: Int,
            refI: Int
        ) {
            val ax = px[i0][j0]; val ay = py[i0][j0]; val az = pz[i0][j0]
            val bx = px[i1][j1]; val by = py[i1][j1]; val bz = pz[i1][j1]
            val dx = px[i2][j2]; val dy = py[i2][j2]; val dz = pz[i2][j2]
            val ux = bx - ax; val uy = by - ay; val uz = bz - az
            val vx = dx - ax; val vy = dy - ay; val vz = dz - az
            var fx = uy * vz - uz * vy
            var fy = uz * vx - ux * vz
            var fz = ux * vy - uy * vx
            val rx = (ax + bx + dx) / 3f - cx[refI]
            val ry = (ay + by + dy) / 3f - cy[refI]
            val rz = (az + bz + dz) / 3f - cz[refI]
            val sign = if (invertNormals) -1f else 1f
            if ((fx * rx + fy * ry + fz * rz) * sign < 0f) {
                fx = -fx; fy = -fy; fz = -fz
            }
            nx[i0][j0] += fx; ny[i0][j0] += fy; nz[i0][j0] += fz
            nx[i1][j1] += fx; ny[i1][j1] += fy; nz[i1][j1] += fz
            nx[i2][j2] += fx; ny[i2][j2] += fy; nz[i2][j2] += fz
        }

        for (i in 0 until rings - 1) {
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                accumFace(i, j, i, jn, i + 1, jn, i)
                accumFace(i, j, i + 1, jn, i + 1, j, i + 1)
            }
        }

        for (i in 0 until rings) {
            for (j in 0 until slices) {
                val len = sqrt(nx[i][j] * nx[i][j] + ny[i][j] * ny[i][j] + nz[i][j] * nz[i][j])
                if (len > 1e-5f) {
                    nx[i][j] /= len; ny[i][j] /= len; nz[i][j] /= len
                } else {
                    val rx = px[i][j] - cx[i]
                    val ry = py[i][j] - cy[i]
                    val rz = pz[i][j] - cz[i]
                    val rl = max(1e-5f, sqrt(rx * rx + ry * ry + rz * rz))
                    val s = if (invertNormals) -1f else 1f
                    nx[i][j] = (rx / rl) * s; ny[i][j] = (ry / rl) * s; nz[i][j] = (rz / rl) * s
                }
            }
        }

        for (i in 0 until rings - 1) {
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                MeshPrimitives.pushQuadSmoothAuto(
                    out,
                    px[i][j], py[i][j], pz[i][j], nx[i][j], ny[i][j], nz[i][j], cr[i][j], cg[i][j], cb[i][j],
                    px[i][jn], py[i][jn], pz[i][jn], nx[i][jn], ny[i][jn], nz[i][jn], cr[i][jn], cg[i][jn], cb[i][jn],
                    px[i + 1][jn], py[i + 1][jn], pz[i + 1][jn], nx[i + 1][jn], ny[i + 1][jn], nz[i + 1][jn], cr[i + 1][jn], cg[i + 1][jn], cb[i + 1][jn],
                    px[i + 1][j], py[i + 1][j], pz[i + 1][j], nx[i + 1][j], ny[i + 1][j], nz[i + 1][j], cr[i + 1][j], cg[i + 1][j], cb[i + 1][j]
                )
            }
        }

        if (capBack) {
            val i = 0
            val capN = if (invertNormals) 1f else -1f
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                MeshPrimitives.pushTriSmooth(
                    out,
                    cx[i], cy[i], cz[i], 0f, 0f, capN, cr[i][j], cg[i][j], cb[i][j],
                    px[i][jn], py[i][jn], pz[i][jn], 0f, 0f, capN, cr[i][jn], cg[i][jn], cb[i][jn],
                    px[i][j], py[i][j], pz[i][j], 0f, 0f, capN, cr[i][j], cg[i][j], cb[i][j]
                )
            }
        }
        if (capFront) {
            val i = rings - 1
            val capN = if (invertNormals) -1f else 1f
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                MeshPrimitives.pushTriSmooth(
                    out,
                    cx[i], cy[i], cz[i], 0f, 0f, capN, cr[i][j], cg[i][j], cb[i][j],
                    px[i][j], py[i][j], pz[i][j], 0f, 0f, capN, cr[i][j], cg[i][j], cb[i][j],
                    px[i][jn], py[i][jn], pz[i][jn], 0f, 0f, capN, cr[i][jn], cg[i][jn], cb[i][jn]
                )
            }
        }
    }

    /**
     * Adds a curved, swept tapered horn/fang along a quadratic Bezier path.
     */
    private fun appendCurvedHorn(
        out: MutableList<Float>,
        p0x: Float, p0y: Float, p0z: Float,
        p1x: Float, p1y: Float, p1z: Float,
        p2x: Float, p2y: Float, p2z: Float,
        baseRx: Float, baseRy: Float,
        tipRadius: Float,
        rings: Int,
        slices: Int,
        baseColor: ColorRGB,
        tipColor: ColorRGB
    ) {
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings)
        val cy = FloatArray(rings)
        val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val twoPi = (PI * 2.0).toFloat()
        for (i in 0 until rings) {
            val t = i.toFloat() / (rings - 1)
            val x = evalQuadBezier(p0x, p1x, p2x, t)
            val y = evalQuadBezier(p0y, p1y, p2y, t)
            val z = evalQuadBezier(p0z, p1z, p2z, t)
            cx[i] = x; cy[i] = y; cz[i] = z

            val tn = (t + 0.04f).coerceAtMost(1f)
            val tp = (t - 0.04f).coerceAtLeast(0f)
            var tx = evalQuadBezier(p0x, p1x, p2x, tn) - evalQuadBezier(p0x, p1x, p2x, tp)
            var ty = evalQuadBezier(p0y, p1y, p2y, tn) - evalQuadBezier(p0y, p1y, p2y, tp)
            var tz = evalQuadBezier(p0z, p1z, p2z, tn) - evalQuadBezier(p0z, p1z, p2z, tp)
            val tLen = max(1e-5f, sqrt(tx * tx + ty * ty + tz * tz))
            tx /= tLen; ty /= tLen; tz /= tLen

            // Orthonormal cross-section frame (side, up)
            val refX = if (abs(tx) < 0.85f) 1f else 0f
            val refY = if (refX == 0f) 1f else 0f
            var sx = ty * 0f - tz * refY
            var sy = tz * refX - tx * 0f
            var sz = tx * refY - ty * refX
            val sLen = max(1e-5f, sqrt(sx * sx + sy * sy + sz * sz))
            sx /= sLen; sy /= sLen; sz /= sLen
            val ux = ty * sz - tz * sy
            val uy = tz * sx - tx * sz
            val uz = tx * sy - ty * sx

            val taper = (1f - t).pow(0.75f)
            val rx = lerp(tipRadius, baseRx, taper)
            val ry = lerp(tipRadius, baseRy, taper)
            val col = lerpColor(baseColor, tipColor, t.pow(0.85f))

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val ca = cos(a); val sa = sin(a)
                // Subtle fluted ridge pinch at 4 angles for organic horn texture
                val flute = 1f + 0.08f * cos(a * 4f) * (1f - t * 0.6f)
                val ox = (sx * ca * rx + ux * sa * ry) * flute
                val oy = (sy * ca * rx + uy * sa * ry) * flute
                val oz = (sz * ca * rx + uz * sa * ry) * flute
                px[i][j] = x + ox; py[i][j] = y + oy; pz[i][j] = z + oz
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }

        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb, capBack = false, capFront = false)
    }

    /**
     * Sculpted armored body carapace segment with overlapping flared chitin skirt,
     * muscular lateral width, pale segmented ventral belly scutes, swept-back dorsal horn,
     * and twin angled flank spines.
     */
    fun buildBodySegmentMesh(): RawMesh {
        val out = ArrayList<Float>(4096)

        val zVals = floatArrayOf(-0.88f, -0.76f, -0.52f, -0.20f, 0.14f, 0.44f, 0.68f, 0.86f)
        val rVals = floatArrayOf(0.74f, 1.18f, 1.24f, 1.13f, 1.17f, 1.07f, 0.87f, 0.72f)
        val rings = zVals.size
        val slices = 16

        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings)
        val cy = FloatArray(rings)
        val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cCrest = rgb("#322d29")
        val cRim = rgb("#655b4e")
        val cFlank = rgb("#4c4640")
        val cJoint = rgb("#211d1a")
        val cBelly = rgb("#b4a488")
        val cBellyCrease = rgb("#7b6d58")

        val twoPi = (PI * 2.0).toFloat()
        for (i in 0 until rings) {
            val z = zVals[i]
            val r = rVals[i]
            val isSkirtRim = (i == 1 || i == 2)
            val isJoint = (i == 0 || i == rings - 1)
            cx[i] = 0f; cy[i] = 0f; cz[i] = z

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a) // +1 right, -1 left
                val cosA = cos(a) // +1 dorsal top, -1 ventral belly

                // Muscular elliptical cross-section + dorsal armor keel + flattened belly
                val dorsalKeel = if (cosA > 0f) 1f + 0.14f * cosA.pow(4f) else 1f
                val lateralArmor = 1.18f + 0.06f * abs(sinA).pow(3f)
                val verticalScale = if (cosA >= 0f) 1.04f * dorsalKeel else 0.74f

                px[i][j] = sinA * r * lateralArmor
                py[i][j] = cosA * r * verticalScale
                pz[i][j] = z

                val baseCol = when {
                    isJoint -> cJoint
                    cosA < -0.18f -> {
                        val bellyFactor = ((-cosA - 0.18f) / 0.82f).coerceIn(0f, 1f)
                        val creaseCol = if (i == 1 || i == 6) cBellyCrease else cBelly
                        lerpColor(cFlank, creaseCol, bellyFactor)
                    }
                    cosA > 0.68f -> {
                        val ridgeT = ((cosA - 0.68f) / 0.32f).coerceIn(0f, 1f)
                        val topCol = if (isSkirtRim) cRim else cCrest
                        lerpColor(cFlank, topCol, ridgeT)
                    }
                    else -> {
                        if (isSkirtRim) lerpColor(cFlank, cRim, 0.45f) else cFlank
                    }
                }
                cr[i][j] = baseCol.r; cg[i][j] = baseCol.g; cb[i][j] = baseCol.b
            }
        }

        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb, capBack = true, capFront = true)

        // Swept-back curved dorsal chitin spine
        val hornRoot = rgb("#332e2a")
        val hornTip = rgb("#e3d6be")
        appendCurvedHorn(
            out,
            0f, 0.96f, 0.16f,
            0f, 1.54f, -0.18f,
            0f, 1.90f, -0.84f,
            baseRx = 0.18f, baseRy = 0.34f, tipRadius = 0.022f,
            rings = 7, slices = 8,
            baseColor = hornRoot, tipColor = hornTip
        )

        // Twin angled lateral armor spines
        for (side in floatArrayOf(-1f, 1f)) {
            appendCurvedHorn(
                out,
                side * 1.06f, 0.12f, 0.08f,
                side * 1.48f, 0.28f, -0.24f,
                side * 1.66f, 0.48f, -0.76f,
                baseRx = 0.14f, baseRy = 0.20f, tipRadius = 0.018f,
                rings = 6, slices = 7,
                baseColor = hornRoot, tipColor = hornTip
            )
        }

        return RawMesh(out.toFloatArray())
    }

    /**
     * Segmented tapering whip/stinger tail tip so the worm never ends in a flat cylinder cut.
     */
    fun buildTailTipMesh(): RawMesh {
        val out = ArrayList<Float>(2048)
        val rings = 11
        val slices = 14
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings)
        val cy = FloatArray(rings)
        val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cCarapace = rgb("#453f3a")
        val cCrest = rgb("#2c2825")
        val cBelly = rgb("#a6967a")
        val cStinger = rgb("#1f1a18")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val t = i.toFloat() / (rings - 1) // 0 = stinger tip (-Z), 1 = collar (+Z)
            val z = lerp(-2.05f, 0.78f, t)
            val yOff = (1f - t).pow(2.2f) * 0.42f // upward curved scorpion-like tail tip
            val rBase = (0.03f + t.pow(0.85f) * 1.02f) * (1f + 0.08f * sin(t * PI.toFloat() * 6f))
            cx[i] = 0f; cy[i] = yOff; cz[i] = z

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a); val cosA = cos(a)
                px[i][j] = sinA * rBase * 1.12f
                py[i][j] = yOff + cosA * rBase * (if (cosA >= 0f) 1.02f else 0.78f)
                pz[i][j] = z

                val col = when {
                    t < 0.22f -> cStinger
                    cosA < -0.2f -> lerpColor(cCarapace, cBelly, (-cosA - 0.2f) / 0.8f)
                    else -> lerpColor(cCarapace, cCrest, (cosA.coerceAtLeast(0f)))
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }

        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb, capBack = true, capFront = true)
        return RawMesh(out.toFloatArray())
    }

    /**
     * Sculpted armored Leviathan Cranium with overhanging brow shields, twin swept crown horns,
     * snout crest horn, and a deep dark recessed throat cavity for the molten magma core.
     */
    fun buildSkullMesh(): RawMesh {
        val out = ArrayList<Float>(5000)

        // Outer armored cranium from neck (-0.92) to heavy snout hood (+0.96)
        val zVals = floatArrayOf(-0.92f, -0.62f, -0.24f, 0.14f, 0.46f, 0.74f, 0.96f)
        val rxVals = floatArrayOf(1.06f, 1.32f, 1.48f, 1.44f, 1.24f, 0.94f, 0.56f)
        val ryTopVals = floatArrayOf(0.95f, 1.14f, 1.22f, 1.12f, 0.92f, 0.64f, 0.34f)
        val ryBotVals = floatArrayOf(0.76f, 0.86f, 0.88f, 0.74f, 0.48f, 0.24f, 0.08f)
        val yCenterVals = floatArrayOf(0.0f, 0.05f, 0.10f, 0.14f, 0.20f, 0.26f, 0.30f)

        val rings = zVals.size
        val slices = 18
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings)
        val cy = FloatArray(rings)
        val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cCrown = rgb("#332e2b")
        val cArmor = rgb("#524b44")
        val cBrowHighlight = rgb("#73685a")
        val cThroatDark = rgb("#1b0905")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val z = zVals[i]
            val rx = rxVals[i]
            val ryTop = ryTopVals[i]
            val ryBot = ryBotVals[i]
            val yc = yCenterVals[i]
            cx[i] = 0f; cy[i] = yc; cz[i] = z

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a); val cosA = cos(a)

                // Sculpted brow overhang above eye sockets on mid-anterior rings
                val browShelf = if (i in 2..4 && cosA in 0.22f..0.72f && abs(sinA) > 0.55f) 1.18f else 1f
                // Cheek flange
                val cheekFlare = if (i in 1..3 && abs(sinA) > 0.78f && cosA in -0.25f..0.3f) 1.14f else 1f

                val xPos = sinA * rx * browShelf * cheekFlare
                val yPos = yc + if (cosA >= 0f) {
                    cosA * ryTop * (1f + 0.12f * cosA.pow(3f))
                } else {
                    // Scoop upward toward the front so the jaws open into a dark gullet
                    val frontOpen = if (i >= 4) 0.35f else 1f
                    cosA * ryBot * frontOpen
                }

                px[i][j] = xPos
                py[i][j] = yPos
                pz[i][j] = z

                val col = when {
                    i >= 5 && cosA < 0.1f -> cThroatDark
                    browShelf > 1.05f || cheekFlare > 1.05f -> cBrowHighlight
                    cosA > 0.65f -> lerpColor(cArmor, cCrown, (cosA - 0.65f) / 0.35f)
                    cosA < -0.35f -> lerpColor(cArmor, cThroatDark, ((-cosA - 0.35f) / 0.65f) * 0.75f)
                    else -> cArmor
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb, capBack = true, capFront = true)

        // Recessed Dark Gullet Cone inside the front mouth opening (blocks side light, frames magma core)
        val gRings = 4
        val gSlices = 14
        val gpx = Array(gRings) { FloatArray(gSlices) }
        val gpy = Array(gRings) { FloatArray(gSlices) }
        val gpz = Array(gRings) { FloatArray(gSlices) }
        val gcx = FloatArray(gRings)
        val gcy = FloatArray(gRings)
        val gcz = FloatArray(gRings)
        val gcr = Array(gRings) { FloatArray(gSlices) }
        val gcg = Array(gRings) { FloatArray(gSlices) }
        val gcb = Array(gRings) { FloatArray(gSlices) }
        val gZ = floatArrayOf(-0.10f, 0.18f, 0.44f, 0.68f)
        val gR = floatArrayOf(0.32f, 0.54f, 0.68f, 0.74f)
        for (i in 0 until gRings) {
            gcx[i] = 0f; gcy[i] = 0.04f; gcz[i] = gZ[i]
            for (j in 0 until gSlices) {
                val a = (j.toFloat() / gSlices) * twoPi
                gpx[i][j] = sin(a) * gR[i] * 1.1f
                gpy[i][j] = 0.04f + cos(a) * gR[i] * 0.85f
                gpz[i][j] = gZ[i]
                gcr[i][j] = cThroatDark.r; gcg[i][j] = cThroatDark.g; gcb[i][j] = cThroatDark.b
            }
        }
        emitSmoothLoftedGrid(out, gRings, gSlices, gpx, gpy, gpz, gcx, gcy, gcz, gcr, gcg, gcb, capBack = true, capFront = false, invertNormals = true)

        // Twin Massive Swept-Back Crown Horns
        val hornRoot = rgb("#332e2a")
        val hornTip = rgb("#e2d4bc")
        for (side in floatArrayOf(-1f, 1f)) {
            appendCurvedHorn(
                out,
                side * 0.68f, 0.78f, -0.05f,
                side * 1.08f, 1.38f, -0.62f,
                side * 1.36f, 1.78f, -1.42f,
                baseRx = 0.24f, baseRy = 0.34f, tipRadius = 0.025f,
                rings = 8, slices = 9,
                baseColor = hornRoot, tipColor = hornTip
            )
            // Lower cheek spur horn
            appendCurvedHorn(
                out,
                side * 1.18f, -0.10f, -0.06f,
                side * 1.56f, -0.16f, -0.46f,
                side * 1.72f, -0.12f, -0.96f,
                baseRx = 0.16f, baseRy = 0.20f, tipRadius = 0.02f,
                rings = 6, slices = 7,
                baseColor = hornRoot, tipColor = hornTip
            )
        }

        // Sharp Nasal Rostrum Horn
        appendCurvedHorn(
            out,
            0f, 0.72f, 0.62f,
            0f, 1.08f, 0.42f,
            0f, 1.26f, 0.02f,
            baseRx = 0.14f, baseRy = 0.24f, tipRadius = 0.02f,
            rings = 6, slices = 7,
            baseColor = hornRoot, tipColor = hornTip
        )

        return RawMesh(out.toFloatArray())
    }

    /**
     * Sculpted armored upper or lower jaw beak plate lined with sharp curved inner fangs.
     * Hinges at local origin (0,0,0), extends forward along +Z.
     */
    fun buildJawPlateMesh(isUpper: Boolean): RawMesh {
        val out = ArrayList<Float>(2400)
        val rings = 6
        val slices = 10
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings)
        val cy = FloatArray(rings)
        val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cOuter = rgb("#47413b")
        val cRidge = rgb("#695f53")
        val cInner = rgb("#2a120a")
        val twoPi = (PI * 2.0).toFloat()
        val dir = if (isUpper) 1f else -1f

        for (i in 0 until rings) {
            val t = i.toFloat() / (rings - 1)
            val z = t * 1.18f
            // Upper jaw hooks downward at tip, lower jaw hooks upward at chin
            val yCenter = -dir * (t * t * 0.26f)
            val width = lerp(0.74f, 0.22f, t.pow(1.1f))
            val thick = lerp(0.28f, 0.10f, t)
            cx[i] = 0f; cy[i] = yCenter; cz[i] = z

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a); val cosA = cos(a)
                px[i][j] = sinA * width
                py[i][j] = yCenter + cosA * thick
                pz[i][j] = z

                val col = when {
                    cosA * dir > 0.35f -> lerpColor(cOuter, cRidge, t)
                    cosA * dir < -0.25f -> cInner
                    else -> cOuter
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb, capBack = true, capFront = true)

        // Inner biting fangs pointing toward the opposing jaw
        val fangRoot = rgb("#7c7060")
        val fangTip = rgb("#f0e6d2")
        val fangOffsets = arrayOf(
            floatArrayOf(-0.22f, 0.96f, 0.42f, 0.10f),
            floatArrayOf(0.22f, 0.96f, 0.42f, 0.10f),
            floatArrayOf(-0.46f, 0.56f, 0.32f, 0.085f),
            floatArrayOf(0.46f, 0.56f, 0.32f, 0.085f)
        )
        for (f in fangOffsets) {
            val fx = f[0]; val fz = f[1]; val fLen = f[2]; val fRad = f[3]
            val t = (fz / 1.18f).coerceIn(0f, 1f)
            val baseY = -dir * (t * t * 0.26f) - dir * lerp(0.18f, 0.06f, t)
            appendCurvedHorn(
                out,
                fx, baseY, fz,
                fx * 0.92f, baseY - dir * fLen * 0.55f, fz + 0.04f,
                fx * 0.85f, baseY - dir * fLen, fz - 0.10f,
                baseRx = fRad, baseRy = fRad, tipRadius = 0.012f,
                rings = 5, slices = 6,
                baseColor = fangRoot, tipColor = fangTip
            )
        }

        return RawMesh(out.toFloatArray())
    }

    /**
     * Sickle-shaped segmented lateral pincer mandible curving outward then hooking sharply inward
     * with 3 serrated inner teeth. Built explicitly per side to preserve outward CCW winding.
     */
    fun buildCurvedMandibleMesh(sideSign: Float): RawMesh {
        val out = ArrayList<Float>(2800)
        val rings = 9
        val slices = 8

        val p0x = 0f; val p0z = 0f
        val p1x = sideSign * 0.68f; val p1z = 0.72f
        val p2x = -sideSign * 0.18f; val p2z = 1.56f

        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings)
        val cy = FloatArray(rings)
        val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cArmor = rgb("#3b3530")
        val cBlade = rgb("#cfc2ab")
        val cTip = rgb("#e8dcc6")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val t = i.toFloat() / (rings - 1)
            val x = evalQuadBezier(p0x, p1x, p2x, t)
            val z = evalQuadBezier(p0z, p1z, p2z, t)
            cx[i] = x; cy[i] = 0f; cz[i] = z

            val tn = (t + 0.04f).coerceAtMost(1f)
            val tp = (t - 0.04f).coerceAtLeast(0f)
            var tx = evalQuadBezier(p0x, p1x, p2x, tn) - evalQuadBezier(p0x, p1x, p2x, tp)
            var tz = evalQuadBezier(p0z, p1z, p2z, tn) - evalQuadBezier(p0z, p1z, p2z, tp)
            val tLen = max(1e-5f, sqrt(tx * tx + tz * tz))
            tx /= tLen; tz /= tLen

            // Radial outward in XZ plane: (tz, 0, -tx)
            val rxAxis = tz; val rzAxis = -tx
            val segPinch = 1f - 0.10f * sin(t * PI.toFloat() * 4f)
            val w = lerp(0.32f, 0.025f, t.pow(0.72f)) * segPinch
            val h = lerp(0.24f, 0.02f, t.pow(0.78f)) * segPinch

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val ca = cos(a); val sa = sin(a)
                px[i][j] = x + rxAxis * ca * w
                py[i][j] = sa * h
                pz[i][j] = z + rzAxis * ca * w

                // Inner biting edge points toward -sideSign
                val isInner = (rxAxis * ca * sideSign) < -0.25f
                val col = when {
                    t > 0.72f -> lerpColor(cBlade, cTip, (t - 0.72f) / 0.28f)
                    isInner -> lerpColor(cArmor, cBlade, 0.78f)
                    else -> cArmor
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb, capBack = true, capFront = true)

        // 3 Curved Inner Serrated Barbs along the pincer curve
        val barbTs = floatArrayOf(0.32f, 0.54f, 0.74f)
        for ((idx, bt) in barbTs.withIndex()) {
            val bx = evalQuadBezier(p0x, p1x, p2x, bt)
            val bz = evalQuadBezier(p0z, p1z, p2z, bt)
            val barbLen = 0.36f - idx * 0.06f
            appendCurvedHorn(
                out,
                bx - sideSign * 0.10f, 0f, bz,
                bx - sideSign * (0.10f + barbLen * 0.55f), 0f, bz - 0.08f,
                bx - sideSign * (0.10f + barbLen), 0f, bz - 0.22f,
                baseRx = 0.075f - idx * 0.01f, baseRy = 0.065f, tipRadius = 0.01f,
                rings = 5, slices = 6,
                baseColor = cArmor, tipColor = cTip
            )
        }

        return RawMesh(out.toFloatArray())
    }
}
