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
 * Generates smooth-shaded anatomical meshes for the articulated Hero Climber.
 * Local space convention: -Z = forward, +Z = back, +Y = up, +X = character's right/left.
 */
object ClimberMeshFactory {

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
        capBottom: Boolean = true,
        capTop: Boolean = true
    ) {
        val nx = Array(rings) { FloatArray(slices) }
        val ny = Array(rings) { FloatArray(slices) }
        val nz = Array(rings) { FloatArray(slices) }

        fun accum(i0: Int, j0: Int, i1: Int, j1: Int, i2: Int, j2: Int, refI: Int) {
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
            if (fx * rx + fy * ry + fz * rz < 0f) {
                fx = -fx; fy = -fy; fz = -fz
            }
            nx[i0][j0] += fx; ny[i0][j0] += fy; nz[i0][j0] += fz
            nx[i1][j1] += fx; ny[i1][j1] += fy; nz[i1][j1] += fz
            nx[i2][j2] += fx; ny[i2][j2] += fy; nz[i2][j2] += fz
        }

        for (i in 0 until rings - 1) {
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                accum(i, j, i, jn, i + 1, jn, i)
                accum(i, j, i + 1, jn, i + 1, j, i + 1)
            }
        }
        for (i in 0 until rings) {
            for (j in 0 until slices) {
                val len = sqrt(nx[i][j] * nx[i][j] + ny[i][j] * ny[i][j] + nz[i][j] * nz[i][j])
                if (len > 1e-5f) {
                    nx[i][j] /= len; ny[i][j] /= len; nz[i][j] /= len
                } else {
                    ny[i][j] = 1f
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
        if (capBottom) {
            val i = 0
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                MeshPrimitives.pushTriSmooth(
                    out,
                    cx[i], cy[i], cz[i], 0f, -1f, 0f, cr[i][j], cg[i][j], cb[i][j],
                    px[i][jn], py[i][jn], pz[i][jn], 0f, -1f, 0f, cr[i][jn], cg[i][jn], cb[i][jn],
                    px[i][j], py[i][j], pz[i][j], 0f, -1f, 0f, cr[i][j], cg[i][j], cb[i][j]
                )
            }
        }
        if (capTop) {
            val i = rings - 1
            for (j in 0 until slices) {
                val jn = (j + 1) % slices
                MeshPrimitives.pushTriSmooth(
                    out,
                    cx[i], cy[i], cz[i], 0f, 1f, 0f, cr[i][j], cg[i][j], cb[i][j],
                    px[i][j], py[i][j], pz[i][j], 0f, 1f, 0f, cr[i][j], cg[i][j], cb[i][j],
                    px[i][jn], py[i][jn], pz[i][jn], 0f, 1f, 0f, cr[i][jn], cg[i][jn], cb[i][jn]
                )
            }
        }
    }

    private fun appendRoundedEllipsoid(
        out: MutableList<Float>,
        ox: Float, oy: Float, oz: Float,
        rx: Float, ry: Float, rz: Float,
        col: ColorRGB,
        stacks: Int = 8,
        slices: Int = 12
    ) {
        val twoPi = (PI * 2.0).toFloat()
        for (i in 0 until stacks) {
            val p0 = (i.toFloat() / stacks - 0.5f) * PI.toFloat()
            val p1 = ((i + 1).toFloat() / stacks - 0.5f) * PI.toFloat()
            val y0 = sin(p0); val r0 = cos(p0)
            val y1 = sin(p1); val r1 = cos(p1)
            for (j in 0 until slices) {
                val a0 = (j.toFloat() / slices) * twoPi
                val a1 = ((j + 1).toFloat() / slices) * twoPi
                val s0 = sin(a0); val c0 = cos(a0)
                val s1 = sin(a1); val c1 = cos(a1)

                fun nx(sx: Float, r: Float): Float = (sx * r) / rx
                fun ny(y: Float): Float = y / ry
                fun nz(cz: Float, r: Float): Float = (cz * r) / rz
                fun norm(vx: Float, vy: Float, vz: Float): FloatArray {
                    val l = max(1e-5f, sqrt(vx * vx + vy * vy + vz * vz))
                    return floatArrayOf(vx / l, vy / l, vz / l)
                }

                val nA = norm(nx(s0, r0), ny(y0), nz(c0, r0))
                val nB = norm(nx(s1, r0), ny(y0), nz(c1, r0))
                val nC = norm(nx(s1, r1), ny(y1), nz(c1, r1))
                val nD = norm(nx(s0, r1), ny(y1), nz(c0, r1))

                MeshPrimitives.pushQuadSmoothAuto(
                    out,
                    ox + s0 * r0 * rx, oy + y0 * ry, oz + c0 * r0 * rz, nA[0], nA[1], nA[2], col.r, col.g, col.b,
                    ox + s1 * r0 * rx, oy + y0 * ry, oz + c1 * r0 * rz, nB[0], nB[1], nB[2], col.r, col.g, col.b,
                    ox + s1 * r1 * rx, oy + y1 * ry, oz + c1 * r1 * rz, nC[0], nC[1], nC[2], col.r, col.g, col.b,
                    ox + s0 * r1 * rx, oy + y1 * ry, oz + c0 * r1 * rz, nD[0], nD[1], nD[2], col.r, col.g, col.b
                )
            }
        }
    }

    /**
     * Athletic expedition torso (origin at hip/pelvis y = 0, shoulders at y = 0.64f, facing -Z)
     * with baked leather climbing belt, brass buckle, cross-chest harness, and explorer backpack.
     */
    fun buildTorsoMesh(): RawMesh {
        val out = ArrayList<Float>(5200)
        val yVals = floatArrayOf(0.00f, 0.08f, 0.16f, 0.30f, 0.46f, 0.58f, 0.66f, 0.72f)
        val rxVals = floatArrayOf(0.18f, 0.195f, 0.18f, 0.21f, 0.255f, 0.24f, 0.12f, 0.085f)
        val rzVals = floatArrayOf(0.125f, 0.135f, 0.12f, 0.145f, 0.165f, 0.145f, 0.095f, 0.075f)
        val rings = yVals.size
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

        val cTunic = rgb("#266c7a")
        val cTunicDark = rgb("#1b4d58")
        val cCollar = rgb("#3c4854")
        val cBelt = rgb("#5c3a21")
        val cBuckle = rgb("#e0ac3c")
        val cTrouser = rgb("#313a47")
        val cPack = rgb("#6b4728")
        val cRope = rgb("#c9b084")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val y = yVals[i]
            val rx = rxVals[i]
            val rz = rzVals[i]
            cx[i] = 0f; cy[i] = y; cz[i] = 0f
            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a); val cosA = cos(a) // cosA < 0 is front (-Z)
                // Chest pectoral swell on front upper rings
                val chestFill = if (i in 3..5 && cosA < -0.25f) 1.08f else 1.0f
                px[i][j] = sinA * rx
                py[i][j] = y
                pz[i][j] = cosA * rz * chestFill

                val col = when {
                    i == 0 -> cTrouser
                    i == 1 -> if (cosA < -0.82f) cBuckle else cBelt
                    i >= 6 -> cCollar
                    // Diagonal shoulder harness strap across chest
                    i in 2..5 && abs(sinA * 0.8f - (y - 0.34f) * 1.4f) < 0.16f && abs(cosA) > 0.4f -> cBelt
                    cosA > 0.4f -> cTunicDark
                    else -> lerpColor(cTunicDark, cTunic, (y / 0.58f).coerceIn(0.35f, 1f))
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb)

        // Rugged climbing backpack on +Z back
        appendRoundedEllipsoid(out, 0f, 0.38f, 0.18f, 0.17f, 0.20f, 0.095f, cPack, stacks = 6, slices = 10)
        // Rolled climbing rope strapped atop the backpack
        appendRoundedEllipsoid(out, 0f, 0.58f, 0.17f, 0.15f, 0.055f, 0.065f, cRope, stacks = 5, slices = 10)

        return RawMesh(out.toFloatArray())
    }

    /**
     * Sculpted human head (origin at neck base y = 0, facing -Z) with jawline, nose, eyes,
     * layered chestnut hair, and brass-rimmed expedition goggles on the forehead.
     */
    fun buildHeadMesh(): RawMesh {
        val out = ArrayList<Float>(5200)
        val cSkin = rgb("#ebb792")
        val cSkinShade = rgb("#d1946e")
        val cHair = rgb("#3b2214")
        val cHairHi = rgb("#593722")
        val cEye = rgb("#1f242c")
        val cStrap = rgb("#403126")
        val cBrass = rgb("#d8a642")
        val cLens = rgb("#6ee2f0")

        // Neck column
        val nCyl = MeshPrimitives.createCylinder(0.068f, 0.078f, 0.12f, 10, colorInt = Color.parseColor("#d9a07b"))
        val mat = FloatArray(16)
        android.opengl.Matrix.setIdentityM(mat, 0)
        android.opengl.Matrix.translateM(mat, 0, 0f, 0.05f, 0f)
        val b = MeshBatchBuilder()
        b.addTransformed(nCyl, mat)
        val neckRaw = b.build().vertices
        for (f in neckRaw) out.add(f)

        // Sculpted Cranium & Jaw (slight chin taper toward -Z, -Y)
        val rings = 9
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
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val v = i.toFloat() / (rings - 1) // 0=chin, 1=crown
            val phi = (v - 0.5f) * PI.toFloat()
            val y = 0.24f + sin(phi) * 0.185f
            val rLat = cos(phi) * 0.155f
            val rDepth = cos(phi) * 0.172f
            cx[i] = 0f; cy[i] = y; cz[i] = 0f

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a); val cosA = cos(a)
                // Taper lower jaw forward & narrower for a realistic chin
                val jawTaper = if (v < 0.42f && cosA < 0f) 0.86f else 1f
                px[i][j] = sinA * rLat * jawTaper
                py[i][j] = y
                pz[i][j] = cosA * rDepth * (if (v < 0.35f && cosA < -0.5f) 1.06f else 1f)

                val isHair = (v > 0.68f) || (cosA > 0.15f && v > 0.32f) || (v > 0.56f && abs(sinA) > 0.65f)
                val col = when {
                    isHair -> lerpColor(cHair, cHairHi, (v - 0.32f).coerceIn(0f, 1f))
                    v < 0.24f -> cSkinShade
                    else -> cSkin
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb, capBottom = true, capTop = true)

        // Subtle sculpted nose bridge & ears
        appendRoundedEllipsoid(out, 0f, 0.225f, -0.176f, 0.024f, 0.036f, 0.028f, cSkinShade, 4, 6)
        appendRoundedEllipsoid(out, -0.152f, 0.23f, 0.01f, 0.022f, 0.042f, 0.026f, cSkinShade, 4, 6)
        appendRoundedEllipsoid(out, 0.152f, 0.23f, 0.01f, 0.022f, 0.042f, 0.026f, cSkinShade, 4, 6)

        // Expressive eyes & eyebrows on -Z face
        for (side in floatArrayOf(-1f, 1f)) {
            appendRoundedEllipsoid(out, side * 0.056f, 0.252f, -0.156f, 0.020f, 0.018f, 0.016f, cEye, 4, 6)
            appendRoundedEllipsoid(out, side * 0.058f, 0.282f, -0.154f, 0.032f, 0.009f, 0.014f, cHair, 3, 6)
        }

        // Tousled hair bangs & volume crest
        appendRoundedEllipsoid(out, 0f, 0.375f, 0.01f, 0.156f, 0.085f, 0.172f, cHairHi, 5, 10)
        appendRoundedEllipsoid(out, -0.05f, 0.355f, -0.11f, 0.08f, 0.048f, 0.075f, cHair, 4, 8)
        appendRoundedEllipsoid(out, 0.06f, 0.358f, -0.105f, 0.075f, 0.045f, 0.075f, cHairHi, 4, 8)

        // Brass-rimmed expedition goggles pushed onto forehead
        appendRoundedEllipsoid(out, 0f, 0.325f, 0.01f, 0.162f, 0.024f, 0.174f, cStrap, 4, 12)
        for (side in floatArrayOf(-1f, 1f)) {
            appendRoundedEllipsoid(out, side * 0.062f, 0.332f, -0.155f, 0.046f, 0.038f, 0.026f, cBrass, 4, 8)
            appendRoundedEllipsoid(out, side * 0.062f, 0.332f, -0.166f, 0.033f, 0.026f, 0.018f, cLens, 4, 8)
        }

        return RawMesh(out.toFloatArray())
    }

    /**
     * Upper leg/thigh (pivot at hip top y=0, extending down to knee y=-0.40f).
     */
    fun buildThighMesh(): RawMesh {
        val out = ArrayList<Float>(1600)
        val yVals = floatArrayOf(0.03f, -0.04f, -0.18f, -0.32f, -0.40f)
        val rVals = floatArrayOf(0.082f, 0.106f, 0.098f, 0.084f, 0.072f)
        val rings = yVals.size
        val slices = 12
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings); val cy = FloatArray(rings); val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cTrouser = rgb("#323c4a")
        val cShade = rgb("#242b36")
        val cKneePad = rgb("#5e432b")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val y = yVals[i]; val r = rVals[i]
            cx[i] = 0f; cy[i] = y; cz[i] = 0f
            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a); val cosA = cos(a)
                px[i][j] = sinA * r * 0.96f
                py[i][j] = y
                pz[i][j] = cosA * r * 1.06f
                val col = when {
                    i >= 3 && cosA < -0.3f -> cKneePad
                    cosA > 0.35f -> cShade
                    else -> cTrouser
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb)
        return RawMesh(out.toFloatArray())
    }

    /**
     * Articulated lower leg + contoured climbing boot (pivot at knee y=0, foot bottom at y=-0.43f,
     * toe extending toward -Z). Neutral light upper boot allows runtime tier tinting while keeping sole dark.
     */
    fun buildShinBootMesh(): RawMesh {
        val out = ArrayList<Float>(2400)
        val yVals = floatArrayOf(0.02f, -0.08f, -0.22f, -0.30f, -0.36f, -0.43f)
        val rVals = floatArrayOf(0.070f, 0.076f, 0.064f, 0.078f, 0.084f, 0.082f)
        val zShifts = floatArrayOf(0f, 0.005f, 0f, -0.015f, -0.048f, -0.055f)
        val zStretch = floatArrayOf(1.0f, 1.04f, 1.0f, 1.15f, 1.55f, 1.62f)
        val rings = yVals.size
        val slices = 12

        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings); val cy = FloatArray(rings); val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cCalf = rgb("#6a7380")
        val cBootUpper = rgb("#f0ebe4") // tinted by boot tier color in Renderer
        val cSole = rgb("#322923")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val y = yVals[i]; val r = rVals[i]
            cx[i] = 0f; cy[i] = y; cz[i] = zShifts[i]
            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                val sinA = sin(a); val cosA = cos(a)
                px[i][j] = sinA * r
                py[i][j] = y
                pz[i][j] = zShifts[i] + cosA * r * zStretch[i]
                val col = when {
                    i >= 5 -> cSole
                    i >= 3 -> cBootUpper
                    else -> cCalf
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb)
        return RawMesh(out.toFloatArray())
    }

    /**
     * Upper arm with tunic shoulder cap and rolled sleeve cuff (pivot at shoulder y=0, elbow y=-0.29f).
     */
    fun buildUpperArmMesh(): RawMesh {
        val out = ArrayList<Float>(1400)
        val yVals = floatArrayOf(0.04f, -0.03f, -0.15f, -0.22f, -0.29f)
        val rVals = floatArrayOf(0.058f, 0.080f, 0.072f, 0.062f, 0.054f)
        val rings = yVals.size
        val slices = 10
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings); val cy = FloatArray(rings); val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cSleeve = rgb("#266c7a")
        val cCuff = rgb("#1b4d58")
        val cSkin = rgb("#ebb792")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val y = yVals[i]; val r = rVals[i]
            cx[i] = 0f; cy[i] = y; cz[i] = 0f
            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                px[i][j] = sin(a) * r
                py[i][j] = y
                pz[i][j] = cos(a) * r
                val col = when {
                    i <= 2 -> cSleeve
                    i == 3 -> cCuff
                    else -> cSkin
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb)
        return RawMesh(out.toFloatArray())
    }

    /**
     * Forearm with leather wrist bracer and gripping gloved hand (pivot at elbow y=0, hand at y=-0.30f).
     */
    fun buildForearmHandMesh(): RawMesh {
        val out = ArrayList<Float>(1600)
        val yVals = floatArrayOf(0.02f, -0.06f, -0.15f, -0.22f, -0.27f, -0.31f)
        val rVals = floatArrayOf(0.052f, 0.056f, 0.048f, 0.052f, 0.058f, 0.040f)
        val rings = yVals.size
        val slices = 10
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings); val cy = FloatArray(rings); val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cSkin = rgb("#ebb792")
        val cBracer = rgb("#633e23")
        val cGlove = rgb("#452b18")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val y = yVals[i]; val r = rVals[i]
            cx[i] = 0f; cy[i] = y; cz[i] = 0f
            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                px[i][j] = sin(a) * r * (if (i >= 4) 0.90f else 1f)
                py[i][j] = y
                pz[i][j] = cos(a) * r * (if (i >= 4) 1.15f else 1f)
                val col = when {
                    i >= 4 -> cGlove
                    i >= 2 -> cBracer
                    else -> cSkin
                }
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb)
        return RawMesh(out.toFloatArray())
    }

    /**
     * Draped flowing explorer scarf ribbon trailing smoothly toward +Z with undulating cloth wave.
     */
    fun buildFlowingScarfMesh(): RawMesh {
        val out = ArrayList<Float>(1400)
        val rings = 8
        val slices = 8
        val px = Array(rings) { FloatArray(slices) }
        val py = Array(rings) { FloatArray(slices) }
        val pz = Array(rings) { FloatArray(slices) }
        val cx = FloatArray(rings); val cy = FloatArray(rings); val cz = FloatArray(rings)
        val cr = Array(rings) { FloatArray(slices) }
        val cg = Array(rings) { FloatArray(slices) }
        val cb = Array(rings) { FloatArray(slices) }

        val cScarfRoot = rgb("#c93820")
        val cScarfMid = rgb("#e64d29")
        val cScarfTip = rgb("#f08d37")
        val twoPi = (PI * 2.0).toFloat()

        for (i in 0 until rings) {
            val t = i.toFloat() / (rings - 1)
            val z = t * 0.62f
            val y = -t * 0.14f + sin(t * PI.toFloat() * 1.6f) * 0.045f
            val w = lerp(0.15f, 0.06f, t.pow(0.8f))
            val h = lerp(0.055f, 0.020f, t)
            cx[i] = 0f; cy[i] = y; cz[i] = z
            val col = if (t < 0.5f) lerpColor(cScarfRoot, cScarfMid, t * 2f) else lerpColor(cScarfMid, cScarfTip, (t - 0.5f) * 2f)

            for (j in 0 until slices) {
                val a = (j.toFloat() / slices) * twoPi
                px[i][j] = sin(a) * w
                py[i][j] = y + cos(a) * h
                pz[i][j] = z
                cr[i][j] = col.r; cg[i][j] = col.g; cb[i][j] = col.b
            }
        }
        emitSmoothLoftedGrid(out, rings, slices, px, py, pz, cx, cy, cz, cr, cg, cb)
        return RawMesh(out.toFloatArray())
    }
}
