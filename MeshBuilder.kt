package com.example.graphics

import android.graphics.Color
import android.opengl.Matrix
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Interleaved vertex format: [x, y, z, nx, ny, nz, r, g, b] = 9 floats per vertex.
 */
class RawMesh(val vertices: FloatArray) {
    val vertexCount: Int get() = vertices.size / 9

    fun toFloatBuffer(): FloatBuffer =
        ByteBuffer.allocateDirect(vertices.size * 4)
            .order(ByteOrder.nativeOrder())
            .asFloatBuffer()
            .apply {
                put(vertices)
                position(0)
            }
}

class MeshBatchBuilder {
    private var data = FloatArray(9 * 1024)
    private var count = 0

    private fun ensureCapacity(extraFloats: Int) {
        if (count + extraFloats <= data.size) return
        var newCap = data.size * 2
        while (newCap < count + extraFloats) newCap *= 2
        data = data.copyOf(newCap)
    }

    fun addTransformed(mesh: RawMesh, matrix: FloatArray, tintColorInt: Int = Color.WHITE) {
        val src = mesh.vertices
        val rTint = Color.red(tintColorInt) / 255f
        val gTint = Color.green(tintColorInt) / 255f
        val bTint = Color.blue(tintColorInt) / 255f
        ensureCapacity(src.size)

        val m0 = matrix[0]; val m1 = matrix[1]; val m2 = matrix[2]
        val m4 = matrix[4]; val m5 = matrix[5]; val m6 = matrix[6]
        val m8 = matrix[8]; val m9 = matrix[9]; val m10 = matrix[10]
        val m12 = matrix[12]; val m13 = matrix[13]; val m14 = matrix[14]

        var i = 0
        while (i < src.size) {
            val x = src[i]; val y = src[i + 1]; val z = src[i + 2]
            val nx = src[i + 3]; val ny = src[i + 4]; val nz = src[i + 5]
            val r = src[i + 6]; val g = src[i + 7]; val b = src[i + 8]

            data[count++] = m0 * x + m4 * y + m8 * z + m12
            data[count++] = m1 * x + m5 * y + m9 * z + m13
            data[count++] = m2 * x + m6 * y + m10 * z + m14

            var tnx = m0 * nx + m4 * ny + m8 * nz
            var tny = m1 * nx + m5 * ny + m9 * nz
            var tnz = m2 * nx + m6 * ny + m10 * nz
            val nLen = sqrt(tnx * tnx + tny * tny + tnz * tnz)
            if (nLen > 1e-5f) {
                tnx /= nLen; tny /= nLen; tnz /= nLen
            } else {
                tny = 1f
            }
            data[count++] = tnx
            data[count++] = tny
            data[count++] = tnz

            data[count++] = r * rTint
            data[count++] = g * gTint
            data[count++] = b * bTint
            i += 9
        }
    }

    fun build(): RawMesh = RawMesh(data.copyOf(count))
}

object MeshPrimitives {
    private fun pushTri(
        out: MutableList<Float>,
        ax: Float, ay: Float, az: Float,
        bx: Float, by: Float, bz: Float,
        cx: Float, cy: Float, cz: Float,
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
            ny = 1f
        }
        out.add(ax); out.add(ay); out.add(az); out.add(nx); out.add(ny); out.add(nz); out.add(r); out.add(g); out.add(b)
        out.add(bx); out.add(by); out.add(bz); out.add(nx); out.add(ny); out.add(nz); out.add(r); out.add(g); out.add(b)
        out.add(cx); out.add(cy); out.add(cz); out.add(nx); out.add(ny); out.add(nz); out.add(r); out.add(g); out.add(b)
    }

    fun pushTriSmooth(
        out: MutableList<Float>,
        ax: Float, ay: Float, az: Float, anx: Float, any: Float, anz: Float, ar: Float, ag: Float, ab: Float,
        bx: Float, by: Float, bz: Float, bnx: Float, bny: Float, bnz: Float, br: Float, bg: Float, bb: Float,
        cx: Float, cy: Float, cz: Float, cnx: Float, cny: Float, cnz: Float, cr: Float, cg: Float, cb: Float
    ) {
        val ux = bx - ax; val uy = by - ay; val uz = bz - az
        val vx = cx - ax; val vy = cy - ay; val vz = cz - az
        val fx = uy * vz - uz * vy
        val fy = uz * vx - ux * vz
        val fz = ux * vy - uy * vx
        val avgNx = anx + bnx + cnx
        val avgNy = any + bny + cny
        val avgNz = anz + bnz + cnz
        val flip = (fx * avgNx + fy * avgNy + fz * avgNz) < 0f
        if (!flip) {
            out.add(ax); out.add(ay); out.add(az); out.add(anx); out.add(any); out.add(anz); out.add(ar); out.add(ag); out.add(ab)
            out.add(bx); out.add(by); out.add(bz); out.add(bnx); out.add(bny); out.add(bnz); out.add(br); out.add(bg); out.add(bb)
            out.add(cx); out.add(cy); out.add(cz); out.add(cnx); out.add(cny); out.add(cnz); out.add(cr); out.add(cg); out.add(cb)
        } else {
            out.add(ax); out.add(ay); out.add(az); out.add(anx); out.add(any); out.add(anz); out.add(ar); out.add(ag); out.add(ab)
            out.add(cx); out.add(cy); out.add(cz); out.add(cnx); out.add(cny); out.add(cnz); out.add(cr); out.add(cg); out.add(cb)
            out.add(bx); out.add(by); out.add(bz); out.add(bnx); out.add(bny); out.add(bnz); out.add(br); out.add(bg); out.add(bb)
        }
    }

    fun pushQuadSmoothAuto(
        out: MutableList<Float>,
        ax: Float, ay: Float, az: Float, anx: Float, any: Float, anz: Float, ar: Float, ag: Float, ab: Float,
        bx: Float, by: Float, bz: Float, bnx: Float, bny: Float, bnz: Float, br: Float, bg: Float, bb: Float,
        cx: Float, cy: Float, cz: Float, cnx: Float, cny: Float, cnz: Float, cr: Float, cg: Float, cb: Float,
        dx: Float, dy: Float, dz: Float, dnx: Float, dny: Float, dnz: Float, dr: Float, dg: Float, db: Float
    ) {
        pushTriSmooth(out, ax, ay, az, anx, any, anz, ar, ag, ab, bx, by, bz, bnx, bny, bnz, br, bg, bb, cx, cy, cz, cnx, cny, cnz, cr, cg, cb)
        pushTriSmooth(out, ax, ay, az, anx, any, anz, ar, ag, ab, cx, cy, cz, cnx, cny, cnz, cr, cg, cb, dx, dy, dz, dnx, dny, dnz, dr, dg, db)
    }

    private fun pushQuad(
        out: MutableList<Float>,
        ax: Float, ay: Float, az: Float,
        bx: Float, by: Float, bz: Float,
        cx: Float, cy: Float, cz: Float,
        dx: Float, dy: Float, dz: Float,
        r: Float, g: Float, b: Float
    ) {
        pushTri(out, ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b)
        pushTri(out, ax, ay, az, cx, cy, cz, dx, dy, dz, r, g, b)
    }

    fun createBox(sx: Float = 1f, sy: Float = 1f, sz: Float = 1f, colorInt: Int = Color.WHITE): RawMesh {
        val hx = sx * 0.5f; val hy = sy * 0.5f; val hz = sz * 0.5f
        val r = Color.red(colorInt) / 255f
        val g = Color.green(colorInt) / 255f
        val b = Color.blue(colorInt) / 255f
        val out = ArrayList<Float>(36 * 9)
        // +Z front
        pushQuad(out, -hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz, r, g, b)
        // -Z back
        pushQuad(out, hx, -hy, -hz, -hx, -hy, -hz, -hx, hy, -hz, hx, hy, -hz, r, g, b)
        // +X right
        pushQuad(out, hx, -hy, hz, hx, -hy, -hz, hx, hy, -hz, hx, hy, hz, r, g, b)
        // -X left
        pushQuad(out, -hx, -hy, -hz, -hx, -hy, hz, -hx, hy, hz, -hx, hy, -hz, r, g, b)
        // +Y top
        pushQuad(out, -hx, hy, hz, hx, hy, hz, hx, hy, -hz, -hx, hy, -hz, r, g, b)
        // -Y bottom
        pushQuad(out, -hx, -hy, -hz, hx, -hy, -hz, hx, -hy, hz, -hx, -hy, hz, r, g, b)
        return RawMesh(out.toFloatArray())
    }

    fun createCylinder(
        radiusTop: Float,
        radiusBottom: Float,
        height: Float,
        segments: Int = 12,
        thetaStart: Float = 0f,
        thetaLength: Float = (PI * 2.0).toFloat(),
        openEnded: Boolean = false,
        colorInt: Int = Color.WHITE
    ): RawMesh {
        val r = Color.red(colorInt) / 255f
        val g = Color.green(colorInt) / 255f
        val b = Color.blue(colorInt) / 255f
        val hy = height * 0.5f
        val out = ArrayList<Float>(segments * 12 * 9)

        for (i in 0 until segments) {
            val a0 = thetaStart + (i.toFloat() / segments) * thetaLength
            val a1 = thetaStart + ((i + 1).toFloat() / segments) * thetaLength
            val s0 = sin(a0); val c0 = cos(a0)
            val s1 = sin(a1); val c1 = cos(a1)

            val b0x = s0 * radiusBottom; val b0z = c0 * radiusBottom
            val b1x = s1 * radiusBottom; val b1z = c1 * radiusBottom
            val t0x = s0 * radiusTop; val t0z = c0 * radiusTop
            val t1x = s1 * radiusTop; val t1z = c1 * radiusTop

            pushQuad(out, b0x, -hy, b0z, b1x, -hy, b1z, t1x, hy, t1z, t0x, hy, t0z, r, g, b)
            if (!openEnded) {
                if (radiusTop > 0.001f) {
                    pushTri(out, 0f, hy, 0f, t0x, hy, t0z, t1x, hy, t1z, r, g, b)
                }
                if (radiusBottom > 0.001f) {
                    pushTri(out, 0f, -hy, 0f, b1x, -hy, b1z, b0x, -hy, b0z, r, g, b)
                }
            }
        }
        return RawMesh(out.toFloatArray())
    }

    fun createArcBalcony(
        innerRadius: Float,
        outerRadius: Float,
        arcSpan: Float,
        thickness: Float,
        segments: Int = 10,
        colorInt: Int = Color.WHITE
    ): RawMesh {
        val r = Color.red(colorInt) / 255f
        val g = Color.green(colorInt) / 255f
        val b = Color.blue(colorInt) / 255f
        val out = ArrayList<Float>((segments * 4 + 2) * 6 * 9)
        val yTop = 0f
        val yBot = -thickness

        for (i in 0 until segments) {
            val a0 = -arcSpan * 0.5f + (i.toFloat() / segments) * arcSpan
            val a1 = -arcSpan * 0.5f + ((i + 1).toFloat() / segments) * arcSpan
            val s0 = sin(a0); val c0 = cos(a0)
            val s1 = sin(a1); val c1 = cos(a1)

            val i0x = s0 * innerRadius; val i0z = c0 * innerRadius
            val i1x = s1 * innerRadius; val i1z = c1 * innerRadius
            val o0x = s0 * outerRadius; val o0z = c0 * outerRadius
            val o1x = s1 * outerRadius; val o1z = c1 * outerRadius

            // Top
            pushQuad(out, i0x, yTop, i0z, o0x, yTop, o0z, o1x, yTop, o1z, i1x, yTop, i1z, r, g, b)
            // Bottom
            pushQuad(out, i0x, yBot, i0z, i1x, yBot, i1z, o1x, yBot, o1z, o0x, yBot, o0z, r, g, b)
            // Outer rim
            pushQuad(out, o0x, yBot, o0z, o1x, yBot, o1z, o1x, yTop, o1z, o0x, yTop, o0z, r, g, b)
            // Inner rim
            pushQuad(out, i1x, yBot, i1z, i0x, yBot, i0z, i0x, yTop, i0z, i1x, yTop, i1z, r, g, b)

            if (i == 0) {
                pushQuad(out, i0x, yBot, i0z, o0x, yBot, o0z, o0x, yTop, o0z, i0x, yTop, i0z, r, g, b)
            }
            if (i == segments - 1) {
                pushQuad(out, o1x, yBot, o1z, i1x, yBot, i1z, i1x, yTop, i1z, o1x, yTop, o1z, r, g, b)
            }
        }
        return RawMesh(out.toFloatArray())
    }

    fun createOctahedron(radius: Float = 1f, colorInt: Int = Color.WHITE): RawMesh {
        val r = Color.red(colorInt) / 255f
        val g = Color.green(colorInt) / 255f
        val b = Color.blue(colorInt) / 255f
        val out = ArrayList<Float>(24 * 9)
        val top = floatArrayOf(0f, radius, 0f)
        val bot = floatArrayOf(0f, -radius, 0f)
        val ring = arrayOf(
            floatArrayOf(radius, 0f, 0f),
            floatArrayOf(0f, 0f, radius),
            floatArrayOf(-radius, 0f, 0f),
            floatArrayOf(0f, 0f, -radius)
        )
        for (i in 0 until 4) {
            val a = ring[i]
            val c = ring[(i + 1) % 4]
            pushTri(out, top[0], top[1], top[2], c[0], c[1], c[2], a[0], a[1], a[2], r, g, b)
            pushTri(out, bot[0], bot[1], bot[2], a[0], a[1], a[2], c[0], c[1], c[2], r, g, b)
        }
        return RawMesh(out.toFloatArray())
    }

    fun createSphere(radius: Float = 1f, stacks: Int = 8, slices: Int = 12, colorInt: Int = Color.WHITE): RawMesh {
        val r = Color.red(colorInt) / 255f
        val g = Color.green(colorInt) / 255f
        val b = Color.blue(colorInt) / 255f
        val invR = if (radius > 1e-5f) 1f / radius else 1f
        val out = ArrayList<Float>(stacks * slices * 6 * 9)
        for (i in 0 until stacks) {
            val v0 = i.toFloat() / stacks
            val v1 = (i + 1).toFloat() / stacks
            val p0 = (v0 - 0.5f) * PI.toFloat()
            val p1 = (v1 - 0.5f) * PI.toFloat()
            val y0 = sin(p0) * radius; val r0 = cos(p0) * radius
            val y1 = sin(p1) * radius; val r1 = cos(p1) * radius
            for (j in 0 until slices) {
                val u0 = (j.toFloat() / slices) * PI.toFloat() * 2f
                val u1 = ((j + 1).toFloat() / slices) * PI.toFloat() * 2f
                val ax = sin(u0) * r0; val az = cos(u0) * r0
                val bx = sin(u1) * r0; val bz = cos(u1) * r0
                val cx = sin(u1) * r1; val cz = cos(u1) * r1
                val dx = sin(u0) * r1; val dz = cos(u0) * r1
                pushQuadSmoothAuto(
                    out,
                    ax, y0, az, ax * invR, y0 * invR, az * invR, r, g, b,
                    bx, y0, bz, bx * invR, y0 * invR, bz * invR, r, g, b,
                    cx, y1, cz, cx * invR, y1 * invR, cz * invR, r, g, b,
                    dx, y1, dz, dx * invR, y1 * invR, dz * invR, r, g, b
                )
            }
        }
        return RawMesh(out.toFloatArray())
    }

    fun createTorus(majorR: Float, tubeR: Float, segs: Int = 12, tubeSegs: Int = 6, colorInt: Int = Color.WHITE): RawMesh {
        val r = Color.red(colorInt) / 255f
        val g = Color.green(colorInt) / 255f
        val b = Color.blue(colorInt) / 255f
        val out = ArrayList<Float>(segs * tubeSegs * 6 * 9)
        val twoPi = (PI * 2.0).toFloat()
        fun pt(u: Float, v: Float): FloatArray {
            val cu = cos(u); val su = sin(u)
            val cv = cos(v); val sv = sin(v)
            val ringR = majorR + tubeR * cv
            return floatArrayOf(ringR * cu, ringR * su, tubeR * sv)
        }
        for (i in 0 until segs) {
            val u0 = (i.toFloat() / segs) * twoPi
            val u1 = ((i + 1).toFloat() / segs) * twoPi
            for (j in 0 until tubeSegs) {
                val v0 = (j.toFloat() / tubeSegs) * twoPi
                val v1 = ((j + 1).toFloat() / tubeSegs) * twoPi
                val a = pt(u0, v0); val bPt = pt(u1, v0)
                val c = pt(u1, v1); val d = pt(u0, v1)
                pushQuad(out, a[0], a[1], a[2], bPt[0], bPt[1], bPt[2], c[0], c[1], c[2], d[0], d[1], d[2], r, g, b)
            }
        }
        return RawMesh(out.toFloatArray())
    }

    fun createSkyDome(radius: Float = 142f, stacks: Int = 14, slices: Int = 20): RawMesh {
        val out = ArrayList<Float>(stacks * slices * 6 * 9)
        for (i in 0 until stacks) {
            val v0 = i.toFloat() / stacks
            val v1 = (i + 1).toFloat() / stacks
            val p0 = (v0 - 0.5f) * PI.toFloat()
            val p1 = (v1 - 0.5f) * PI.toFloat()
            val y0 = sin(p0) * radius; val r0 = cos(p0) * radius
            val y1 = sin(p1) * radius; val r1 = cos(p1) * radius
            for (j in 0 until slices) {
                val u0 = (j.toFloat() / slices) * PI.toFloat() * 2f
                val u1 = ((j + 1).toFloat() / slices) * PI.toFloat() * 2f
                val ax = sin(u0) * r0; val az = cos(u0) * r0
                val bx = sin(u1) * r0; val bz = cos(u1) * r0
                val cx = sin(u1) * r1; val cz = cos(u1) * r1
                val dx = sin(u0) * r1; val dz = cos(u0) * r1
                // Inside facing (CCW from interior)
                pushQuad(out, ax, y0, az, bx, y0, bz, cx, y1, cz, dx, y1, dz, 1f, 1f, 1f)
            }
        }
        return RawMesh(out.toFloatArray())
    }

    fun createDiscXZ(radius: Float = 130f, segments: Int = 36): RawMesh {
        val out = ArrayList<Float>(segments * 3 * 9)
        val twoPi = (PI * 2.0).toFloat()
        for (i in 0 until segments) {
            val a0 = (i.toFloat() / segments) * twoPi
            val a1 = ((i + 1).toFloat() / segments) * twoPi
            pushTri(
                out,
                0f, 0f, 0f,
                sin(a0) * radius, 0f, cos(a0) * radius,
                sin(a1) * radius, 0f, cos(a1) * radius,
                1f, 1f, 1f
            )
        }
        return RawMesh(out.toFloatArray())
    }

    /** Evaluates a point along a uniform Catmull-Rom 3D spline. */
    fun evalCatmullRom(pts: Array<FloatArray>, tNorm: Float, out: FloatArray) {
        val n = pts.size
        if (n < 2) return
        val scaled = (tNorm.coerceIn(0f, 0.9999f)) * (n - 1)
        val idx = scaled.toInt().coerceIn(0, n - 2)
        val u = scaled - idx
        val p0 = pts[max(0, idx - 1)]
        val p1 = pts[idx]
        val p2 = pts[idx + 1]
        val p3 = pts[(idx + 2).coerceAtMost(n - 1)]
        val u2 = u * u
        val u3 = u2 * u
        for (k in 0..2) {
            out[k] = 0.5f * (
                (2f * p1[k]) +
                    (-p0[k] + p2[k]) * u +
                    (2f * p0[k] - 5f * p1[k] + 4f * p2[k] - p3[k]) * u2 +
                    (-p0[k] + 3f * p1[k] - 3f * p2[k] + p3[k]) * u3
                )
        }
    }

    fun buildLookAtMatrix(
        eyeX: Float, eyeY: Float, eyeZ: Float,
        targetX: Float, targetY: Float, targetZ: Float,
        outMat: FloatArray
    ) {
        val fx = targetX - eyeX
        val fy = targetY - eyeY
        val fz = targetZ - eyeZ
        val fLen = sqrt(fx * fx + fy * fy + fz * fz)
        if (fLen < 1e-5f) {
            Matrix.setIdentityM(outMat, 0)
            Matrix.translateM(outMat, 0, eyeX, eyeY, eyeZ)
            return
        }
        val zx = fx / fLen; val zy = fy / fLen; val zz = fz / fLen
        // Right-handed basis: X = up x Z, Y = Z x X (so det = +1 and CCW triangles stay CCW!)
        val upX = 0f; val upY = if (kotlin.math.abs(zy) > 0.98f) 0f else 1f; val upZ = if (upY == 0f) 1f else 0f
        var xx = upY * zz - upZ * zy
        var xy = upZ * zx - upX * zz
        var xz = upX * zy - upY * zx
        val xLen = sqrt(xx * xx + xy * xy + xz * xz)
        if (xLen < 1e-5f) {
            xx = 1f; xy = 0f; xz = 0f
        } else {
            xx /= xLen; xy /= xLen; xz /= xLen
        }
        val yx = zy * xz - zz * xy
        val yy = zz * xx - zx * xz
        val yz = zx * xy - zy * xx
        Matrix.setIdentityM(outMat, 0)
        outMat[0] = xx; outMat[1] = xy; outMat[2] = xz
        outMat[4] = yx; outMat[5] = yy; outMat[6] = yz
        outMat[8] = zx; outMat[9] = zy; outMat[10] = zz
        outMat[12] = eyeX; outMat[13] = eyeY; outMat[14] = eyeZ
    }
}
