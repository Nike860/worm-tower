package com.example.graphics

import android.graphics.Color
import android.opengl.Matrix
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Procedural ancient-masonry geometry builders for tower bricks, beveled ashlar quoins,
 * wedge arch voussoirs, stepped corbels, cornice balconies, and detailed alcove/gate arches.
 */
object ArchitectureMeshFactory {

    private fun pushQuadOutward(
        out: MutableList<Float>,
        ax: Float, ay: Float, az: Float,
        bx: Float, by: Float, bz: Float,
        cx: Float, cy: Float, cz: Float,
        dx: Float, dy: Float, dz: Float,
        hx: Float, hy: Float, hz: Float,
        r: Float, g: Float, b: Float
    ) {
        val ux = bx - ax; val uy = by - ay; val uz = bz - az
        val vx = cx - ax; val vy = cy - ay; val vz = cz - az
        var nx = uy * vz - uz * vy
        var ny = uz * vx - ux * vz
        var nz = ux * vy - uy * vx
        val len = sqrt(nx * nx + ny * ny + nz * nz)
        if (len > 1e-6f) {
            nx /= len; ny /= len; nz /= len
        } else {
            nx = hx; ny = hy; nz = hz
        }
        val dot = nx * hx + ny * hy + nz * hz
        if (dot >= 0f) {
            emitTri(out, ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, r, g, b)
            emitTri(out, ax, ay, az, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b)
        } else {
            nx = -nx; ny = -ny; nz = -nz
            emitTri(out, ax, ay, az, cx, cy, cz, bx, by, bz, nx, ny, nz, r, g, b)
            emitTri(out, ax, ay, az, dx, dy, dz, cx, cy, cz, nx, ny, nz, r, g, b)
        }
    }

    private fun emitTri(
        out: MutableList<Float>,
        ax: Float, ay: Float, az: Float,
        bx: Float, by: Float, bz: Float,
        cx: Float, cy: Float, cz: Float,
        nx: Float, ny: Float, nz: Float,
        r: Float, g: Float, b: Float
    ) {
        out.add(ax); out.add(ay); out.add(az); out.add(nx); out.add(ny); out.add(nz); out.add(r); out.add(g); out.add(b)
        out.add(bx); out.add(by); out.add(bz); out.add(nx); out.add(ny); out.add(nz); out.add(r); out.add(g); out.add(b)
        out.add(cx); out.add(cy); out.add(cz); out.add(nx); out.add(ny); out.add(nz); out.add(r); out.add(g); out.add(b)
    }

    /**
     * Unit 1x1x1 beveled masonry brick for the tower shaft (+Z faces outward from tower).
     * Features chiseled front 45-degree bevels and darker mortar-joint recesses.
     */
    fun createBeveledBrickMesh(): RawMesh {
        val out = ArrayList<Float>(32 * 3 * 9)
        val bx = 0.50f; val by = 0.50f
        val fx = 0.42f; val fy = 0.40f
        val zBack = -0.50f
        val zShoulder = 0.32f
        val zFront = 0.50f

        // Shaded tones for mortar crevice vs sunlit chiseled face
        val fR = 1.00f; val fG = 1.00f; val fB = 1.00f
        val topR = 1.00f; val topG = 0.99f; val topB = 0.97f
        val sideR = 0.89f; val sideG = 0.87f; val sideB = 0.84f
        val botR = 0.74f; val botG = 0.71f; val botB = 0.68f
        val mortR = 0.72f; val mortG = 0.68f; val mortB = 0.64f

        // Front chiseled face (+Z)
        pushQuadOutward(out, -fx, -fy, zFront, fx, -fy, zFront, fx, fy, zFront, -fx, fy, zFront, 0f, 0f, 1f, fR, fG, fB)
        // 4 front bevel chamfers
        pushQuadOutward(out, -bx, by, zShoulder, -fx, fy, zFront, fx, fy, zFront, bx, by, zShoulder, 0f, 0.7f, 0.7f, topR, topG, topB)
        pushQuadOutward(out, -bx, -by, zShoulder, bx, -by, zShoulder, fx, -fy, zFront, -fx, -fy, zFront, 0f, -0.7f, 0.7f, botR, botG, botB)
        pushQuadOutward(out, bx, -by, zShoulder, bx, by, zShoulder, fx, fy, zFront, fx, -fy, zFront, 0.7f, 0f, 0.7f, sideR, sideG, sideB)
        pushQuadOutward(out, -bx, -by, zShoulder, -fx, -fy, zFront, -fx, fy, zFront, -bx, by, zShoulder, -0.7f, 0f, 0.7f, sideR, sideG, sideB)

        // 4 recessed mortar side walls (zBack .. zShoulder)
        pushQuadOutward(out, -bx, by, zBack, -bx, by, zShoulder, bx, by, zShoulder, bx, by, zBack, 0f, 1f, 0f, mortR, mortG, mortB)
        pushQuadOutward(out, -bx, -by, zBack, bx, -by, zBack, bx, -by, zShoulder, -bx, -by, zShoulder, 0f, -1f, 0f, mortR, mortG, mortB)
        pushQuadOutward(out, bx, -by, zBack, bx, by, zBack, bx, by, zShoulder, bx, -by, zShoulder, 1f, 0f, 0f, mortR, mortG, mortB)
        pushQuadOutward(out, -bx, -by, zBack, -bx, -by, zShoulder, -bx, by, zShoulder, -bx, by, zBack, -1f, 0f, 0f, mortR, mortG, mortB)

        return RawMesh(out.toFloatArray())
    }

    /**
     * Trapezoidal / beveled stone block (supports both rectangular ashlar stones when topW == botW
     * and wedge-shaped arch voussoirs when topW > botW). Centered around origin in [-0.5..0.5]Y/Z.
     */
    fun createBeveledWedgeStone(
        botW: Float = 1f,
        topW: Float = 1f,
        height: Float = 1f,
        depth: Float = 1f,
        colorInt: Int = Color.WHITE
    ): RawMesh {
        val r = Color.red(colorInt) / 255f
        val g = Color.green(colorInt) / 255f
        val b = Color.blue(colorInt) / 255f
        val out = ArrayList<Float>(44 * 3 * 9)

        val hy = height * 0.5f
        val hz = depth * 0.5f
        val hBot = botW * 0.5f
        val hTop = topW * 0.5f

        val cxIn = 0.06f * min(botW, topW)
        val cyIn = 0.07f * height
        val czIn = 0.09f * depth

        val ibx = hBot - cxIn; val itx = hTop - cxIn
        val iy = hy - cyIn; val iz = hz - czIn

        fun shade(k: Float, quad: BooleanArray) {} // unused
        val sFace = 1.0f
        val sBev = 0.91f
        val sSide = 0.80f

        // Front & Back main faces
        pushQuadOutward(out, -ibx, -iy, hz, ibx, -iy, hz, itx, iy, hz, -itx, iy, hz, 0f, 0f, 1f, r * sFace, g * sFace, b * sFace)
        pushQuadOutward(out, ibx, -iy, -hz, -ibx, -iy, -hz, -itx, iy, -hz, itx, iy, -hz, 0f, 0f, -1f, r * sFace, g * sFace, b * sFace)

        // Top & Bottom main faces
        pushQuadOutward(out, -itx, hy, -iz, -itx, hy, iz, itx, hy, iz, itx, hy, -iz, 0f, 1f, 0f, r * sFace, g * sFace, b * sFace)
        pushQuadOutward(out, -ibx, -hy, iz, -ibx, -hy, -iz, ibx, -hy, -iz, ibx, -hy, iz, 0f, -1f, 0f, r * sSide, g * sSide, b * sSide)

        // Left & Right main faces
        pushQuadOutward(out, hBot, -iy, -iz, hBot, -iy, iz, hTop, iy, iz, hTop, iy, -iz, 1f, 0f, 0f, r * sSide, g * sSide, b * sSide)
        pushQuadOutward(out, -hBot, -iy, iz, -hBot, -iy, -iz, -hTop, iy, -iz, -hTop, iy, iz, -1f, 0f, 0f, r * sSide, g * sSide, b * sSide)

        // Front 4 chamfer bevels
        pushQuadOutward(out, -itx, hy, iz, -itx, iy, hz, itx, iy, hz, itx, hy, iz, 0f, 0.7f, 0.7f, r * sBev, g * sBev, b * sBev)
        pushQuadOutward(out, -ibx, -hy, iz, ibx, -hy, iz, ibx, -iy, hz, -ibx, -iy, hz, 0f, -0.7f, 0.7f, r * sSide, g * sSide, b * sSide)
        pushQuadOutward(out, hBot, -iy, iz, hTop, iy, iz, itx, iy, hz, ibx, -iy, hz, 0.7f, 0f, 0.7f, r * sBev, g * sBev, b * sBev)
        pushQuadOutward(out, -hBot, -iy, iz, -ibx, -iy, hz, -itx, iy, hz, -hTop, iy, iz, -0.7f, 0f, 0.7f, r * sBev, g * sBev, b * sBev)

        // Back 4 chamfer bevels
        pushQuadOutward(out, -itx, hy, -iz, itx, hy, -iz, itx, iy, -hz, -itx, iy, -hz, 0f, 0.7f, -0.7f, r * sBev, g * sBev, b * sBev)
        pushQuadOutward(out, -ibx, -hy, -iz, -ibx, -iy, -hz, ibx, -iy, -hz, ibx, -hy, -iz, 0f, -0.7f, -0.7f, r * sSide, g * sSide, b * sSide)
        pushQuadOutward(out, hBot, -iy, -iz, ibx, -iy, -hz, itx, iy, -hz, hTop, iy, -iz, 0.7f, 0f, -0.7f, r * sBev, g * sBev, b * sBev)
        pushQuadOutward(out, -hBot, -iy, -iz, -hTop, iy, -iz, -itx, iy, -hz, -ibx, -iy, -hz, -0.7f, 0f, -0.7f, r * sBev, g * sBev, b * sBev)

        // 4 outer edge chamfers (Top-Left, Top-Right, Bot-Left, Bot-Right)
        pushQuadOutward(out, -itx, hy, -iz, -hTop, iy, -iz, -hTop, iy, iz, -itx, hy, iz, -0.7f, 0.7f, 0f, r * sBev, g * sBev, b * sBev)
        pushQuadOutward(out, itx, hy, -iz, itx, hy, iz, hTop, iy, iz, hTop, iy, -iz, 0.7f, 0.7f, 0f, r * sBev, g * sBev, b * sBev)
        pushQuadOutward(out, -ibx, -hy, iz, -hBot, -iy, iz, -hBot, -iy, -iz, -ibx, -hy, -iz, -0.7f, -0.7f, 0f, r * sSide, g * sSide, b * sSide)
        pushQuadOutward(out, ibx, -hy, iz, ibx, -hy, -iz, hBot, -iy, -iz, hBot, -iy, iz, 0.7f, -0.7f, 0f, r * sSide, g * sSide, b * sSide)

        return RawMesh(out.toFloatArray())
    }

    /**
     * Stepped 3-tier sculpted stone console corbel supporting balconies (pivots near top wall mount).
     */
    fun createCarvedCorbelMesh(colorInt: Int = Color.parseColor("#988367")): RawMesh {
        val builder = MeshBatchBuilder()
        val unitAshlar = createBeveledWedgeStone(1f, 1f, 1f, 1f, colorInt)
        val mat = FloatArray(16)

        // Top broad shelf bracket
        Matrix.setIdentityM(mat, 0)
        Matrix.translateM(mat, 0, 0f, 0.17f, 0.08f)
        Matrix.scaleM(mat, 0, 0.38f, 0.22f, 0.86f)
        builder.addTransformed(unitAshlar, mat)

        // Middle stepped console
        Matrix.setIdentityM(mat, 0)
        Matrix.translateM(mat, 0, 0f, -0.02f, -0.04f)
        Matrix.scaleM(mat, 0, 0.30f, 0.22f, 0.62f)
        builder.addTransformed(unitAshlar, mat, Color.parseColor("#dcd5ca"))

        // Tapered bottom tail
        Matrix.setIdentityM(mat, 0)
        Matrix.translateM(mat, 0, 0f, -0.21f, -0.15f)
        Matrix.scaleM(mat, 0, 0.22f, 0.22f, 0.38f)
        builder.addTransformed(unitAshlar, mat, Color.parseColor("#c2b9ad"))

        return builder.build()
    }

    /**
     * Two-tier balcony flagstone arc: upper overhanging chamfered cornice pavers + recessed fascia apron.
     */
    fun createCorniceBalconyMesh(
        innerRadius: Float,
        outerRadius: Float,
        arcSpan: Float,
        thickness: Float,
        segments: Int,
        topColorInt: Int,
        apronColorInt: Int
    ): RawMesh {
        val builder = MeshBatchBuilder()
        val mat = FloatArray(16)
        Matrix.setIdentityM(mat, 0)

        val topLipH = min(0.18f, thickness * 0.38f)
        val segSpan = arcSpan / segments
        val tr = Color.red(topColorInt) / 255f
        val tg = Color.green(topColorInt) / 255f
        val tb = Color.blue(topColorInt) / 255f
        val ar = Color.red(apronColorInt) / 255f
        val ag = Color.green(apronColorInt) / 255f
        val ab = Color.blue(apronColorInt) / 255f

        val out = ArrayList<Float>(segments * 30 * 9)
        val yTop = 0.02f
        val yLipBot = yTop - topLipH
        val yApronBot = -thickness

        for (i in 0 until segments) {
            val a0 = -arcSpan * 0.5f + i * segSpan
            val a1 = a0 + segSpan
            val s0 = sin(a0); val c0 = cos(a0)
            val s1 = sin(a1); val c1 = cos(a1)
            val paverShade = if (i % 2 == 0) 1.0f else 0.92f
            val rT = tr * paverShade; val gT = tg * paverShade; val bT = tb * paverShade

            val rIn = innerRadius
            val rLipOut = outerRadius + 0.08f
            val rApronOut = outerRadius - 0.05f

            // Upper flagstone cornice block (with subtle chamfered outer top rim)
            val i0x = s0 * rIn; val i0z = c0 * rIn
            val i1x = s1 * rIn; val i1z = c1 * rIn
            val o0x = s0 * rLipOut; val o0z = c0 * rLipOut
            val o1x = s1 * rLipOut; val o1z = c1 * rLipOut
            val b0x = s0 * (rLipOut - 0.04f); val b0z = c0 * (rLipOut - 0.04f)
            val b1x = s1 * (rLipOut - 0.04f); val b1z = c1 * (rLipOut - 0.04f)

            // Top face
            pushQuadOutward(out, i0x, yTop, i0z, b0x, yTop, b0z, b1x, yTop, b1z, i1x, yTop, i1z, 0f, 1f, 0f, rT, gT, bT)
            // Outer top bevel
            pushQuadOutward(out, b0x, yTop, b0z, o0x, yTop - 0.04f, o0z, o1x, yTop - 0.04f, o1z, b1x, yTop, b1z, (s0 + s1) * 0.5f, 0.7f, (c0 + c1) * 0.5f, rT * 1.04f, gT * 1.04f, bT * 1.04f)
            // Outer rim fascia
            pushQuadOutward(out, o0x, yLipBot, o0z, o1x, yLipBot, o1z, o1x, yTop - 0.04f, o1z, o0x, yTop - 0.04f, o0z, (s0 + s1) * 0.5f, 0f, (c0 + c1) * 0.5f, rT * 0.88f, gT * 0.88f, bT * 0.88f)
            // Underside lip overhang
            pushQuadOutward(out, s0 * rApronOut, yLipBot, c0 * rApronOut, s1 * rApronOut, yLipBot, c1 * rApronOut, o1x, yLipBot, o1z, o0x, yLipBot, o0z, 0f, -1f, 0f, ar * 0.72f, ag * 0.72f, ab * 0.72f)

            if (i == 0) {
                pushQuadOutward(out, i0x, yLipBot, i0z, o0x, yLipBot, o0z, o0x, yTop - 0.04f, o0z, i0x, yTop, i0z, -c0, 0f, s0, rT * 0.85f, gT * 0.85f, bT * 0.85f)
            }
            if (i == segments - 1) {
                pushQuadOutward(out, o1x, yLipBot, o1z, i1x, yLipBot, i1z, i1x, yTop, i1z, o1x, yTop - 0.04f, o1z, c1, 0f, -s1, rT * 0.85f, gT * 0.85f, bT * 0.85f)
            }

            // Lower recessed apron fascia
            val a0x = s0 * rApronOut; val a0z = c0 * rApronOut
            val a1x = s1 * rApronOut; val a1z = c1 * rApronOut
            pushQuadOutward(out, a0x, yApronBot, a0z, a1x, yApronBot, a1z, a1x, yLipBot, a1z, a0x, yLipBot, a0z, (s0 + s1) * 0.5f, 0f, (c0 + c1) * 0.5f, ar, ag, ab)
            pushQuadOutward(out, i0x, yApronBot, i0z, i1x, yApronBot, i1z, a1x, yApronBot, a1z, a0x, yApronBot, a0z, 0f, -1f, 0f, ar * 0.75f, ag * 0.75f, ab * 0.75f)
            if (i == 0) {
                pushQuadOutward(out, i0x, yApronBot, i0z, a0x, yApronBot, a0z, a0x, yLipBot, a0z, i0x, yLipBot, i0z, -c0, 0f, s0, ar * 0.85f, ag * 0.85f, ab * 0.85f)
            }
            if (i == segments - 1) {
                pushQuadOutward(out, a1x, yApronBot, a1z, i1x, yApronBot, i1z, i1x, yLipBot, i1z, a1x, yLipBot, a1z, c1, 0f, -s1, ar * 0.85f, ag * 0.85f, ab * 0.85f)
            }
        }
        builder.addTransformed(RawMesh(out.toFloatArray()), mat)
        return builder.build()
    }

    /**
     * Appends an authentic ancient stone archway with stepped base plinths, beveled quoin pillars,
     * flared impost capitals, 9 interlocking wedge voussoirs, and a protruding sculpted keystone.
     */
    fun appendDetailedArchway(
        bricksBuilder: MeshBatchBuilder,
        ax: Float, ay: Float, az: Float,
        rotY: Float,
        beveledStone: RawMesh,
        voussoirStone: RawMesh,
        isSanctuaryGate: Boolean = false
    ) {
        val parentMat = FloatArray(16)
        val childMat = FloatArray(16)
        val mat = FloatArray(16)
        Matrix.setIdentityM(parentMat, 0)
        Matrix.translateM(parentMat, 0, ax, ay, az)
        Matrix.rotateM(parentMat, 0, Math.toDegrees(rotY.toDouble()).toFloat(), 0f, 1f, 0f)

        val cLight = Color.parseColor(if (isSanctuaryGate) "#dfd0b0" else "#d4c09c")
        val cMid = Color.parseColor("#bfa782")
        val cDark = Color.parseColor("#9f8968")
        val cKey = Color.parseColor(if (isSanctuaryGate) "#ebdcb9" else "#dcc8a4")

        val pillarX = 1.18f
        // Base plinth + quoin pillar courses + flared impost capital
        for (side in floatArrayOf(-1f, 1f)) {
            // Stepped plinth base
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, side * pillarX, 0.14f, 0f)
            Matrix.scaleM(childMat, 0, 0.88f, 0.28f, 0.90f)
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            bricksBuilder.addTransformed(beveledStone, mat, cDark)

            // 4 alternating quoin courses
            val courseY = floatArrayOf(0.50f, 0.94f, 1.38f, 1.82f)
            for ((idx, py) in courseY.withIndex()) {
                val wide = idx % 2 == 0
                Matrix.setIdentityM(childMat, 0)
                Matrix.translateM(childMat, 0, side * (pillarX + if (wide) 0.03f else 0f), py, 0f)
                Matrix.scaleM(childMat, 0, if (wide) 0.66f else 0.56f, 0.43f, if (wide) 0.70f else 0.62f)
                Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
                bricksBuilder.addTransformed(beveledStone, mat, if (wide) cLight else cMid)
            }

            // Flared Impost Capital supporting the arch spring
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, side * (pillarX - 0.02f), 2.16f, 0f)
            Matrix.scaleM(childMat, 0, 0.82f, 0.24f, 0.84f)
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            bricksBuilder.addTransformed(beveledStone, mat, cLight)
        }

        // 9 interlocking trapezoidal Wedge Voussoirs + protruding sculpted Keystone
        val vCount = 9
        val archR = 1.16f
        val springY = 2.28f
        for (i in 0 until vCount) {
            val a = PI.toFloat() * (0.06f + (0.88f * i) / (vCount - 1))
            val isKey = i == vCount / 2
            val isShoulder = i == 0 || i == vCount - 1
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, cos(a) * archR, springY + sin(a) * archR, 0f)
            Matrix.rotateM(childMat, 0, Math.toDegrees((a - PI.toFloat() / 2f).toDouble()).toFloat(), 0f, 0f, 1f)
            val sx = if (isKey) 0.50f else if (isShoulder) 0.46f else 0.42f
            val sy = if (isKey) 0.72f else 0.56f
            val sz = if (isKey) 0.82f else 0.68f
            Matrix.scaleM(childMat, 0, sx, sy, sz)
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            bricksBuilder.addTransformed(voussoirStone, mat, if (isKey) cKey else if (i % 2 == 0) cMid else cLight)
        }

        // Carved cornice cap stone above the keystone on Sanctuary gates (gives heroic crown silhouette)
        if (isSanctuaryGate) {
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, 0f, springY + archR + 0.48f, 0f)
            Matrix.scaleM(childMat, 0, 1.48f, 0.24f, 0.92f)
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            bricksBuilder.addTransformed(beveledStone, mat, cKey)
        }
    }

    /**
     * Appends detailed sculpted alcove doorway framing: plinths, beveled jamb quoins,
     * impost capitals, 11 interlocking wedge voussoirs, and a stepped threshold sill.
     */
    fun appendDetailedAlcoveFrame(
        bricksBuilder: MeshBatchBuilder,
        parentMat: FloatArray,
        halfW: Float,
        springY: Float,
        archRise: Float,
        beveledStone: RawMesh,
        voussoirStone: RawMesh
    ) {
        val childMat = FloatArray(16)
        val mat = FloatArray(16)
        val cLight = Color.parseColor("#d6c29e")
        val cMid = Color.parseColor("#bfa682")
        val cDark = Color.parseColor("#9a8363")
        val cKey = Color.parseColor("#e6d5b2")

        // Stepped threshold sill stone at doorway base
        Matrix.setIdentityM(childMat, 0)
        Matrix.translateM(childMat, 0, 0f, -0.06f, 0.20f)
        Matrix.scaleM(childMat, 0, halfW * 2.25f, 0.18f, 0.85f)
        Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
        bricksBuilder.addTransformed(beveledStone, mat, cMid)

        // Left & right plinth + quoin jambs + impost capital
        val jambY = floatArrayOf(0.40f, 0.92f, 1.44f, 1.94f)
        for (side in floatArrayOf(-1f, 1f)) {
            // Plinth
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, side * (halfW + 0.28f), 0.12f, 0.04f)
            Matrix.scaleM(childMat, 0, 0.80f, 0.26f, 1.04f)
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            bricksBuilder.addTransformed(beveledStone, mat, cDark)

            for ((idx, jy) in jambY.withIndex()) {
                val wide = idx % 2 == 0
                Matrix.setIdentityM(childMat, 0)
                Matrix.translateM(childMat, 0, side * (halfW + 0.26f), jy, -0.02f)
                Matrix.scaleM(childMat, 0, if (wide) 0.68f else 0.56f, 0.50f, if (wide) 0.98f else 0.88f)
                Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
                bricksBuilder.addTransformed(beveledStone, mat, if (wide) cLight else cMid)
            }

            // Impost capital at arch spring
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, side * (halfW + 0.22f), springY - 0.06f, 0.08f)
            Matrix.scaleM(childMat, 0, 0.78f, 0.24f, 0.96f)
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            bricksBuilder.addTransformed(beveledStone, mat, cLight)
        }

        // 11 interlocking wedge voussoirs + projecting sculpted keystone
        val vCount = 11
        val rx = halfW + 0.24f
        val ry = archRise + 0.24f
        for (i in 0 until vCount) {
            val ang = PI.toFloat() * (0.05f + (0.90f * i) / (vCount - 1))
            val isKey = i == vCount / 2
            val nx = cos(ang) / rx
            val ny = sin(ang) / ry
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, cos(ang) * rx, springY + sin(ang) * ry, 0.16f)
            Matrix.rotateM(childMat, 0, Math.toDegrees((atan2(ny, nx) - PI.toFloat() / 2f).toDouble()).toFloat(), 0f, 0f, 1f)
            Matrix.scaleM(
                childMat, 0,
                if (isKey) 0.56f else 0.44f,
                if (isKey) 0.76f else 0.58f,
                if (isKey) 0.86f else 0.74f
            )
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            bricksBuilder.addTransformed(voussoirStone, mat, if (isKey) cKey else if (i % 2 == 0) cMid else cLight)
        }
    }
}
