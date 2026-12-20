package com.example.graphics

import android.graphics.Color
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import com.example.game.ClimberAnimState
import com.example.game.CrumbleStage
import com.example.game.GameConfig
import com.example.game.PlatformData
import com.example.game.PlatformKind
import com.example.game.SimulationEngine
import com.example.game.TowerTierData
import com.example.game.WormAIState
import com.example.game.WormVariant
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

private class GpuMesh(raw: RawMesh) {
    val vertexCount: Int = raw.vertexCount
    val buffer: FloatBuffer = raw.toFloatBuffer()
    var vboId: Int = 0
    var vaoId: Int = 0

    fun uploadIfNeeded() {
        if (vaoId != 0 || vertexCount == 0) return
        val vaos = IntArray(1)
        val vbos = IntArray(1)
        GLES30.glGenVertexArrays(1, vaos, 0)
        GLES30.glGenBuffers(1, vbos, 0)
        vaoId = vaos[0]
        vboId = vbos[0]

        GLES30.glBindVertexArray(vaoId)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, vboId)
        buffer.position(0)
        GLES30.glBufferData(
            GLES30.GL_ARRAY_BUFFER,
            vertexCount * 9 * 4,
            buffer,
            GLES30.GL_STATIC_DRAW
        )
        val stride = 9 * 4
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glVertexAttribPointer(0, 3, GLES30.GL_FLOAT, false, stride, 0)
        GLES30.glEnableVertexAttribArray(1)
        GLES30.glVertexAttribPointer(1, 3, GLES30.GL_FLOAT, false, stride, 3 * 4)
        GLES30.glEnableVertexAttribArray(2)
        GLES30.glVertexAttribPointer(2, 3, GLES30.GL_FLOAT, false, stride, 6 * 4)
        GLES30.glBindVertexArray(0)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, 0)
    }

    fun draw() {
        if (vertexCount == 0) return
        uploadIfNeeded()
        GLES30.glBindVertexArray(vaoId)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, vertexCount)
        GLES30.glBindVertexArray(0)
    }

    fun dispose() {
        if (vaoId != 0) {
            GLES30.glDeleteVertexArrays(1, intArrayOf(vaoId), 0)
            vaoId = 0
        }
        if (vboId != 0) {
            GLES30.glDeleteBuffers(1, intArrayOf(vboId), 0)
            vboId = 0
        }
    }
}

private class StaticTierBatches(
    val mortarMesh: GpuMesh,
    val bricksMesh: GpuMesh,
    val slabsMesh: GpuMesh,
    val alcoveInteriorMesh: GpuMesh,
    val alcoveRunesMesh: GpuMesh,
    val crumbleMeshes: Map<String, GpuMesh>
) {
    fun dispose() {
        mortarMesh.dispose()
        bricksMesh.dispose()
        slabsMesh.dispose()
        alcoveInteriorMesh.dispose()
        alcoveRunesMesh.dispose()
        crumbleMeshes.values.forEach { it.dispose() }
    }
}

class WormTowerRenderer(private val sim: SimulationEngine) : GLSurfaceView.Renderer {
    private lateinit var litProg: LitDioramaProgram
    private lateinit var emissiveProg: EmissiveProgram
    private lateinit var skyProg: SkyDomeProgram
    private lateinit var cloudProg: CloudSeaProgram

    // Shared primitive GPU meshes
    private lateinit var skyMesh: GpuMesh
    private lateinit var cloudDiscMesh: GpuMesh
    private lateinit var cloudRingInnerMesh: GpuMesh
    private lateinit var cloudRingOuterMesh: GpuMesh
    private lateinit var unitBoxMesh: GpuMesh
    private lateinit var unitSphereMesh: GpuMesh
    private lateinit var coinMesh: GpuMesh
    private lateinit var crystalMesh: GpuMesh
    private lateinit var ironRingMesh: GpuMesh
    private lateinit var ventBaseMesh: GpuMesh
    private lateinit var ventCoreMesh: GpuMesh
    private lateinit var wormSegmentMesh: GpuMesh
    private lateinit var wormTailMesh: GpuMesh
    private lateinit var wormSkullMesh: GpuMesh
    private lateinit var wormUpperJawMesh: GpuMesh
    private lateinit var wormLowerJawMesh: GpuMesh
    private lateinit var wormMandibleLeftMesh: GpuMesh
    private lateinit var wormMandibleRightMesh: GpuMesh
    private lateinit var climberTorsoMesh: GpuMesh
    private lateinit var climberHeadMesh: GpuMesh
    private lateinit var climberThighMesh: GpuMesh
    private lateinit var climberShinBootMesh: GpuMesh
    private lateinit var climberUpperArmMesh: GpuMesh
    private lateinit var climberForearmMesh: GpuMesh
    private lateinit var climberScarfMesh: GpuMesh
    private lateinit var tetherMesh: GpuMesh
    private lateinit var brazierMesh: GpuMesh
    private lateinit var reticleMesh: GpuMesh

    private var staticTier: StaticTierBatches? = null
    private var builtMeshVersion = -1

    private val projMatrix = FloatArray(16)
    private val viewMatrix = FloatArray(16)
    private val vpMatrix = FloatArray(16)
    private val modelMatrix = FloatArray(16)
    private val mvpMatrix = FloatArray(16)
    private val tempMatrix = FloatArray(16)

    private var aspectRatio = 16f / 9f
    private var lastFrameNs = 0L

    private val primaryKnots = Array(9) { FloatArray(3) }
    private val twinKnots = Array(6) { FloatArray(3) }
    private val splinePos = FloatArray(3)
    private val splineNext = FloatArray(3)
    private val lookMat = FloatArray(16)

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        GLES30.glClearColor(0.78f, 0.61f, 0.38f, 1f)
        GLES30.glEnable(GLES30.GL_DEPTH_TEST)
        GLES30.glDepthFunc(GLES30.GL_LEQUAL)
        GLES30.glEnable(GLES30.GL_CULL_FACE)
        GLES30.glCullFace(GLES30.GL_BACK)
        GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE_MINUS_SRC_ALPHA)

        litProg = LitDioramaProgram()
        emissiveProg = EmissiveProgram()
        skyProg = SkyDomeProgram()
        cloudProg = CloudSeaProgram()

        skyMesh = GpuMesh(MeshPrimitives.createSkyDome(142f, 8, 12))
        cloudDiscMesh = GpuMesh(MeshPrimitives.createDiscXZ(130f, 24))
        val lowPuff = MeshPrimitives.createSphere(1f, 5, 7, Color.WHITE)
        cloudRingInnerMesh = buildCloudRingMesh(8, GameConfig.TOWER_RADIUS + 5.5f, 4.2f, lowPuff)
        cloudRingOuterMesh = buildCloudRingMesh(10, GameConfig.TOWER_RADIUS + 11.5f, 6.4f, lowPuff)

        unitBoxMesh = GpuMesh(MeshPrimitives.createBox(1f, 1f, 1f, Color.WHITE))
        unitSphereMesh = GpuMesh(MeshPrimitives.createSphere(1f, 6, 8, Color.WHITE))
        coinMesh = GpuMesh(CollectibleMeshFactory.buildMintedCoinMesh(0.39f))
        crystalMesh = GpuMesh(MeshPrimitives.createOctahedron(0.65f, Color.WHITE))
        ironRingMesh = GpuMesh(MeshPrimitives.createTorus(0.36f, 0.095f, 10, 5, Color.parseColor("#d8a648")))
        ventBaseMesh = GpuMesh(MeshPrimitives.createCylinder(0.64f, 0.74f, 0.24f, 8, colorInt = Color.parseColor("#8f7c62")))
        ventCoreMesh = GpuMesh(MeshPrimitives.createCylinder(0.46f, 0.46f, 0.08f, 10, colorInt = Color.parseColor("#7ce8ff")))
        wormSegmentMesh = GpuMesh(WormMeshFactory.buildBodySegmentMesh())
        wormTailMesh = GpuMesh(WormMeshFactory.buildTailTipMesh())
        wormSkullMesh = GpuMesh(WormMeshFactory.buildSkullMesh())
        wormUpperJawMesh = GpuMesh(WormMeshFactory.buildJawPlateMesh(isUpper = true))
        wormLowerJawMesh = GpuMesh(WormMeshFactory.buildJawPlateMesh(isUpper = false))
        wormMandibleLeftMesh = GpuMesh(WormMeshFactory.buildCurvedMandibleMesh(sideSign = -1f))
        wormMandibleRightMesh = GpuMesh(WormMeshFactory.buildCurvedMandibleMesh(sideSign = 1f))
        climberTorsoMesh = GpuMesh(ClimberMeshFactory.buildTorsoMesh())
        climberHeadMesh = GpuMesh(ClimberMeshFactory.buildHeadMesh())
        climberThighMesh = GpuMesh(ClimberMeshFactory.buildThighMesh())
        climberShinBootMesh = GpuMesh(ClimberMeshFactory.buildShinBootMesh())
        climberUpperArmMesh = GpuMesh(ClimberMeshFactory.buildUpperArmMesh())
        climberForearmMesh = GpuMesh(ClimberMeshFactory.buildForearmHandMesh())
        climberScarfMesh = GpuMesh(ClimberMeshFactory.buildFlowingScarfMesh())
        tetherMesh = GpuMesh(MeshPrimitives.createCylinder(0.045f, 0.045f, 1f, 5, colorInt = Color.parseColor("#d8a648")))
        brazierMesh = GpuMesh(MeshPrimitives.createCylinder(0.56f, 0.34f, 0.45f, 8, colorInt = Color.parseColor("#3d4248")))
        reticleMesh = GpuMesh(MeshPrimitives.createTorus(0.72f, 0.08f, 12, 4, Color.parseColor("#5effc0")))

        builtMeshVersion = -1
        lastFrameNs = System.nanoTime()
    }

    private fun buildCloudRingMesh(count: Int, rBase: Float, sBase: Float, unitPuff: RawMesh): GpuMesh {
        val builder = MeshBatchBuilder()
        val mat = FloatArray(16)
        val twoPi = (PI * 2.0).toFloat()
        val warmColor = Color.rgb(245, 212, 158)
        val coolColor = Color.rgb(168, 184, 199)
        for (i in 0 until count) {
            val a = (i.toFloat() / count) * twoPi
            val r = rBase + ((i * 17) % 10) * 0.55f
            val cy = ((i % 3) - 1) * 1.15f
            val sx = sBase * (0.9f + (i % 4) * 0.22f)
            val sy = sBase * (0.36f + (i % 3) * 0.1f)
            val sz = sBase * (0.85f + (i % 3) * 0.2f)
            Matrix.setIdentityM(mat, 0)
            Matrix.translateM(mat, 0, sin(a) * r, cy, cos(a) * r)
            Matrix.rotateM(mat, 0, Math.toDegrees(a.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.scaleM(mat, 0, sx, sy, sz)
            builder.addTransformed(unitPuff, mat, if (i % 3 != 0) warmColor else coolColor)
        }
        return GpuMesh(builder.build())
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        val w = max(1, width)
        val h = max(1, height)
        GLES30.glViewport(0, 0, w, h)
        aspectRatio = w.toFloat() / h.toFloat()
        val fov = if (aspectRatio < 1f) {
            min(82f, GameConfig.FOV / Math.pow(max(aspectRatio, 0.45f).toDouble(), 0.45).toFloat())
        } else {
            GameConfig.FOV
        }
        Matrix.perspectiveM(projMatrix, 0, fov, aspectRatio, 0.5f, 180f)
    }

    override fun onDrawFrame(gl: GL10?) {
        val now = System.nanoTime()
        val dt = ((now - lastFrameNs) / 1_000_000_000.0).toFloat().coerceIn(0.001f, 0.05f)
        lastFrameNs = now

        sim.step(dt, aspectRatio)

        if (sim.tierMeshRebuildVersion != builtMeshVersion) {
            staticTier?.dispose()
            staticTier = buildTierBatches(sim.tierData)
            builtMeshVersion = sim.tierMeshRebuildVersion
        }

        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT or GLES30.GL_DEPTH_BUFFER_BIT)

        Matrix.setLookAtM(
            viewMatrix, 0,
            sim.camPosX, sim.camPosY, sim.camPosZ,
            sim.camLookX, sim.camLookY, sim.camLookZ,
            sin(sim.camRoll), cos(sim.camRoll), 0f
        )
        Matrix.multiplyMM(vpMatrix, 0, projMatrix, 0, viewMatrix, 0)

        val t = sim.totalTime

        // Opaque Geometry First (Early-Z + no blending overhead!)
        GLES30.glDisable(GLES30.GL_BLEND)
        GLES30.glDepthMask(true)
        GLES30.glEnable(GLES30.GL_CULL_FACE)

        // Lit Diorama Shader Setup
        GLES30.glUseProgram(litProg.program)
        val keyAngle = sim.camTheta + 0.92f
        val rimAngle = sim.camTheta + PI.toFloat() * 0.88f
        GLES30.glUniform3f(litProg.uCamPos, sim.camPosX, sim.camPosY, sim.camPosZ)
        GLES30.glUniform3f(litProg.uSunDir, sin(keyAngle) * 26f, 15.5f, cos(keyAngle) * 26f)
        GLES30.glUniform3f(litProg.uRimDir, sin(rimAngle) * 24f, 8.5f, cos(rimAngle) * 24f)

        // 3. Static Batched Tower Architecture
        val batches = staticTier
        if (batches != null) {
            Matrix.setIdentityM(modelMatrix, 0)
            drawLitMesh(batches.mortarMesh, modelMatrix, 1f, 1f, 1f, 0.25f, 0f)
            drawLitMesh(batches.bricksMesh, modelMatrix, 1f, 1f, 1f, 0.35f, 0f)
            drawLitMesh(batches.slabsMesh, modelMatrix, 1f, 1f, 1f, 0.4f, 0f)
            drawLitMesh(batches.alcoveInteriorMesh, modelMatrix, 1f, 1f, 1f, 0.2f, 0f)

            // Glowing emerald alcove runes
            GLES30.glUseProgram(emissiveProg.program)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawEmissiveMesh(batches.alcoveRunesMesh, mvpMatrix, 0.18f, 0.95f, 0.63f, 1.3f, 0.95f, t, false)
        }

        // 4. Dynamic Crumbling Platforms
        GLES30.glUseProgram(litProg.program)
        for (plat in sim.tierData.platforms) {
            if (plat.kind != PlatformKind.CRUMBLE) continue
            val rt = sim.crumbleMap[plat.id]
            if (rt != null && rt.stage == CrumbleStage.FALLEN) continue
            val mesh = batches?.crumbleMeshes?.get(plat.id) ?: continue
            var ox = 0f; var oy = plat.y; var oz = 0f
            if (rt != null && rt.stage == CrumbleStage.SHAKING) {
                ox = sin(t * 58f) * 0.09f
                oy += cos(t * 47f) * 0.05f
                oz = cos(t * 53f) * 0.09f
            }
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, ox, oy, oz)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(plat.theta.toDouble()).toFloat(), 0f, 1f, 0f)
            drawLitMesh(mesh, modelMatrix, 1f, 1f, 1f, 0.45f, 0f)
        }

        // 5. Brass Grapple Anchors & Reticles
        for (anchor in sim.tierData.grapples) {
            if (abs(anchor.y - sim.y) > 22f) continue
            val ax = sin(anchor.theta) * anchor.radius
            val az = cos(anchor.theta) * anchor.radius

            GLES30.glUseProgram(litProg.program)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, ax, anchor.y, az)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(anchor.theta.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.translateM(modelMatrix, 0, 0f, 0f, -0.95f)
            Matrix.scaleM(modelMatrix, 0, 0.22f, 0.22f, 1.9f)
            drawLitMesh(unitBoxMesh, modelMatrix, 0.25f, 0.27f, 0.3f, 0.4f, 0f)

            // Forged iron wall escutcheon bolted into stonework
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, ax, anchor.y, az)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(anchor.theta.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.translateM(modelMatrix, 0, 0f, 0f, -1.52f)
            Matrix.scaleM(modelMatrix, 0, 0.50f, 0.50f, 0.16f)
            drawLitMesh(unitBoxMesh, modelMatrix, 0.22f, 0.23f, 0.26f, 0.45f, 0f)

            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, ax, anchor.y - 0.3f, az)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(anchor.theta.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees((sin(t * 2.2f + anchor.y) * 0.18f).toDouble()).toFloat(), 1f, 0f, 0f)
            drawLitMesh(ironRingMesh, modelMatrix, 1f, 1f, 1f, 0.65f, 0.15f)

            if (sim.activeGrappleId == anchor.id) {
                GLES30.glUseProgram(emissiveProg.program)
                Matrix.setIdentityM(modelMatrix, 0)
                Matrix.translateM(modelMatrix, 0, ax, anchor.y - 0.25f, az)
                Matrix.rotateM(modelMatrix, 0, Math.toDegrees(anchor.theta.toDouble()).toFloat(), 0f, 1f, 0f)
                Matrix.translateM(modelMatrix, 0, 0f, 0f, 0.18f)
                Matrix.rotateM(modelMatrix, 0, t * 160f, 0f, 0f, 1f)
                val s = 1.0f + sin(t * 9f) * 0.14f
                Matrix.scaleM(modelMatrix, 0, s, s, 1f)
                Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
                drawEmissiveMesh(reticleMesh, mvpMatrix, 0.37f, 1f, 0.75f, 1.4f, 0.95f, t, false)
            }
        }

        // 6. Steam Vents (opaque bases & cores; plumes drawn later in translucent pass)
        for (vent in sim.tierData.steamVents) {
            if (abs(vent.y - sim.y) > 22f) continue
            val vx = sin(vent.theta) * vent.radius
            val vz = cos(vent.theta) * vent.radius
            GLES30.glUseProgram(litProg.program)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, vx, vent.y + 0.12f, vz)
            drawLitMesh(ventBaseMesh, modelMatrix, 1f, 1f, 1f, 0.3f, 0f)

            GLES30.glUseProgram(emissiveProg.program)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, vx, vent.y + 0.25f, vz)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawEmissiveMesh(ventCoreMesh, mvpMatrix, 0.48f, 0.92f, 1f, 1.3f, 1f, t, false)
        }

        // 7. Swinging Iron-Chain Braziers
        for (b in sim.tierData.braziers) {
            if (abs(b.pivotY - sim.y) > 22f) continue
            val swing = sin(t * b.swingSpeed + b.phase) * b.swingAmplitude
            val bx = sin(b.theta) * b.radius
            val bz = cos(b.theta) * b.radius

            GLES30.glUseProgram(litProg.program)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, bx, b.pivotY, bz)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(b.theta.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(swing.toDouble()).toFloat(), 0f, 0f, 1f)
            Matrix.translateM(modelMatrix, 0, 0f, -b.chainLength * 0.5f, 0f)
            Matrix.scaleM(modelMatrix, 0, 0.09f, b.chainLength, 0.09f)
            drawLitMesh(unitBoxMesh, modelMatrix, 0.24f, 0.26f, 0.28f, 0.3f, 0f)

            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, bx, b.pivotY, bz)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(b.theta.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(swing.toDouble()).toFloat(), 0f, 0f, 1f)
            Matrix.translateM(modelMatrix, 0, 0f, -b.chainLength, 0f)
            drawLitMesh(brazierMesh, modelMatrix, 1f, 1f, 1f, 0.35f, 0f)

            GLES30.glUseProgram(emissiveProg.program)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, bx, b.pivotY, bz)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(b.theta.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(swing.toDouble()).toFloat(), 0f, 0f, 1f)
            Matrix.translateM(modelMatrix, 0, 0f, -b.chainLength + 0.18f, 0f)
            Matrix.scaleM(modelMatrix, 0, 0.65f, 0.65f, 0.65f)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawEmissiveMesh(crystalMesh, mvpMatrix, 1f, 0.4f, 0.08f, 1.5f, 1f, t, true)
        }

        // 8. Sanctuary Beacon / Tier 20 Summit Crown Crystal (light column drawn in translucent pass)
        run {
            val isSummit = sim.tierData.tier >= GameConfig.TOTAL_TIERS
            val gx = sin(sim.tierData.goalTheta) * (GameConfig.TOWER_RADIUS + 1.25f)
            val gz = cos(sim.tierData.goalTheta) * (GameConfig.TOWER_RADIUS + 1.25f)
            GLES30.glUseProgram(emissiveProg.program)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, gx, sim.tierData.goalY + 1.65f + sin(t * 2.8f) * 0.18f, gz)
            Matrix.rotateM(modelMatrix, 0, t * 80f, 0f, 1f, 0f)
            val s = if (isSummit) 1.25f else 0.9f
            Matrix.scaleM(modelMatrix, 0, s, s, s)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            if (isSummit) {
                drawEmissiveMesh(crystalMesh, mvpMatrix, 1f, 0.85f, 0.3f, 1.8f, 1f, t, false)
            } else {
                drawEmissiveMesh(crystalMesh, mvpMatrix, 0.3f, 0.98f, 0.72f, 1.7f, 1f, t, false)
            }
        }

        // 9. Spinning Collectible Minted Gold Coins
        GLES30.glUseProgram(litProg.program)
        for ((idx, c) in sim.tierData.coins.withIndex()) {
            if (sim.collectedCoins.contains(c.id)) continue
            if (abs(c.y - sim.y) > 22f) continue
            val cx = sin(c.theta) * c.radius
            val cy = c.y + sin(t * 3.4f + idx) * 0.14f
            val cz = cos(c.theta) * c.radius
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, cx, cy, cz)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees((t * 2.5f + idx * 0.7f).toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.rotateM(modelMatrix, 0, sin(t * 2.8f + idx) * 6f, 0f, 0f, 1f)
            drawLitMesh(coinMesh, modelMatrix, 1f, 0.96f, 0.88f, 0.98f, 0.08f)
        }

        // 10. Interactive Masonry Breach Fissure
        if (sim.breachActive) {
            val vib = sin(t * 52f) * 0.045f * sim.breachIntensity
            val bx = sin(sim.breachTheta) * (GameConfig.TOWER_RADIUS + 0.14f)
            val bz = cos(sim.breachTheta) * (GameConfig.TOWER_RADIUS + 0.14f)
            val s = 0.65f + sim.breachIntensity * 0.55f
            GLES30.glUseProgram(emissiveProg.program)
            for (crackAngle in floatArrayOf(20f, -45f, 75f)) {
                Matrix.setIdentityM(modelMatrix, 0)
                Matrix.translateM(modelMatrix, 0, bx, sim.breachY + vib, bz)
                Matrix.rotateM(modelMatrix, 0, Math.toDegrees(sim.breachTheta.toDouble()).toFloat(), 0f, 1f, 0f)
                Matrix.rotateM(modelMatrix, 0, crackAngle, 0f, 0f, 1f)
                Matrix.scaleM(modelMatrix, 0, 0.18f * s, 2.2f * s, 0.15f)
                Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
                drawEmissiveMesh(unitBoxMesh, mvpMatrix, 1f, 0.32f, 0.06f, 1.4f + sim.breachIntensity, 1f, t, true)
            }
        }

        // 11. Colossal Chitinous Leviathan Worm (+ Twin Variant)
        drawGiantWorm(t)

        // 12. Articulated Hero Climber + Taut Grapple Tether
        val blinkVisible = sim.hurtFlash <= 0f || ((sim.invulnTimer * 18f).toInt() % 2 == 0)
        if (blinkVisible) {
            drawClimberCharacter(t)
        }
        if (sim.grappleActive && sim.grappleTarget != null) {
            val a = sim.grappleTarget!!
            val sx = sin(sim.theta) * sim.radius
            val sy = sim.y + 1.3f
            val sz = cos(sim.theta) * sim.radius
            val ex = sin(a.theta) * a.radius
            val ey = a.y - 0.3f
            val ez = cos(a.theta) * a.radius
            val dx = ex - sx; val dy = ey - sy; val dz = ez - sz
            val len = sqrt(dx * dx + dy * dy + dz * dz)
            if (len > 0.05f) {
                GLES30.glUseProgram(litProg.program)
                MeshPrimitives.buildLookAtMatrix((sx + ex) * 0.5f, (sy + ey) * 0.5f, (sz + ez) * 0.5f, ex, ey, ez, lookMat)
                Matrix.rotateM(lookMat, 0, 90f, 1f, 0f, 0f)
                Matrix.scaleM(lookMat, 0, 1f, len, 1f)
                drawLitMesh(tetherMesh, lookMat, 1f, 1f, 1f, 0.5f, 0.2f)
            }
        }

        // 13. Particles: Tumbling Debris, Breach Pebbles, Sparks & Embers
        GLES30.glUseProgram(litProg.program)
        for (d in sim.debris) {
            if (d.life <= 0f) continue
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, d.x, d.y, d.z)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(d.rx.toDouble()).toFloat(), 1f, 0f, 0f)
            Matrix.rotateM(modelMatrix, 0, Math.toDegrees(d.ry.toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.scaleM(modelMatrix, 0, d.scale * 1.15f, d.scale * 0.85f, d.scale)
            drawLitMesh(unitBoxMesh, modelMatrix, 0.72f, 0.62f, 0.48f, 0.3f, 0f)
        }
        for (pb in sim.pebbles) {
            if (pb.life <= 0f) continue
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, pb.x, pb.y, pb.z)
            Matrix.scaleM(modelMatrix, 0, pb.size, pb.size, pb.size)
            drawLitMesh(crystalMesh, modelMatrix, 0.65f, 0.55f, 0.42f, 0.3f, 0f)
        }

        GLES30.glUseProgram(emissiveProg.program)
        for (sp in sim.sparks) {
            if (sp.life <= 0f) continue
            val sc = sp.scale * max(0f, sp.life / sp.maxLife)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, sp.x, sp.y, sp.z)
            Matrix.scaleM(modelMatrix, 0, sc * 1.4f, sc * 1.4f, sc * 1.4f)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawEmissiveMesh(crystalMesh, mvpMatrix, 1f, 0.88f, 0.48f, 1.4f, 1f, t, false)
        }
        for (em in sim.embers) {
            if (em.life <= 0f) continue
            val sc = em.size * max(0f, em.life / em.maxLife)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, em.x, em.y, em.z)
            Matrix.scaleM(modelMatrix, 0, sc * 1.5f, sc * 1.5f, sc * 1.5f)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawEmissiveMesh(crystalMesh, mvpMatrix, 1f, 0.35f, 0.05f, 1.6f, 1f, t, false)
        }

        // 14. Sky Dome (after opaque world -> Early-Z skips covered sky pixels!)
        GLES30.glDepthMask(false)
        GLES30.glUseProgram(skyProg.program)
        Matrix.setIdentityM(modelMatrix, 0)
        Matrix.translateM(modelMatrix, 0, 0f, sim.y, 0f)
        Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
        GLES30.glUniformMatrix4fv(skyProg.uMVP, 1, false, mvpMatrix, 0)
        skyMesh.draw()

        // 15. Translucent Swirling Cloud Sea, Batched Cloud Rings, Steam Plumes & Beacon Beam
        GLES30.glEnable(GLES30.GL_BLEND)
        GLES30.glDisable(GLES30.GL_CULL_FACE)
        GLES30.glUseProgram(cloudProg.program)
        Matrix.setIdentityM(modelMatrix, 0)
        Matrix.translateM(modelMatrix, 0, 0f, sim.tierData.baseY - 12.2f, 0f)
        Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
        GLES30.glUniformMatrix4fv(cloudProg.uMVP, 1, false, mvpMatrix, 0)
        GLES30.glUniform1f(cloudProg.uTime, t)
        cloudDiscMesh.draw()
        GLES30.glEnable(GLES30.GL_CULL_FACE)

        GLES30.glUseProgram(litProg.program)
        Matrix.setIdentityM(modelMatrix, 0)
        Matrix.translateM(modelMatrix, 0, 0f, sim.tierData.baseY - 5.2f, 0f)
        Matrix.rotateM(modelMatrix, 0, Math.toDegrees((t * 0.042f).toDouble()).toFloat(), 0f, 1f, 0f)
        drawLitMesh(cloudRingInnerMesh, modelMatrix, 1f, 1f, 1f, 0.1f, 0.2f, 0.45f)

        Matrix.setIdentityM(modelMatrix, 0)
        Matrix.translateM(modelMatrix, 0, 0f, sim.tierData.baseY - 9.2f, 0f)
        Matrix.rotateM(modelMatrix, 0, Math.toDegrees((-t * 0.028f).toDouble()).toFloat(), 0f, 1f, 0f)
        drawLitMesh(cloudRingOuterMesh, modelMatrix, 1f, 1f, 1f, 0.1f, 0.18f, 0.55f)

        GLES30.glUseProgram(emissiveProg.program)
        for (vent in sim.tierData.steamVents) {
            if (abs(vent.y - sim.y) > 22f) continue
            val vx = sin(vent.theta) * vent.radius
            val vz = cos(vent.theta) * vent.radius
            for (i in 0 until 4) {
                val phase = (t * 1.45f + i / 4f) % 1f
                val s = (0.28f + phase * 0.72f) * sin(phase * PI.toFloat())
                Matrix.setIdentityM(modelMatrix, 0)
                Matrix.translateM(
                    modelMatrix, 0,
                    vx + sin(t * 4f + i * 2f) * 0.16f * phase,
                    vent.y + 0.2f + phase * (vent.boostHeight * 0.92f),
                    vz + cos(t * 3.5f + i * 2f) * 0.16f * phase
                )
                Matrix.scaleM(modelMatrix, 0, s * 0.52f, s * 0.65f, s * 0.52f)
                Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
                drawEmissiveMesh(unitSphereMesh, mvpMatrix, 0.74f, 0.95f, 1f, 1.0f, 0.42f, t, false)
            }
        }
        run {
            val isSummit = sim.tierData.tier >= GameConfig.TOTAL_TIERS
            val gx = sin(sim.tierData.goalTheta) * (GameConfig.TOWER_RADIUS + 1.25f)
            val gz = cos(sim.tierData.goalTheta) * (GameConfig.TOWER_RADIUS + 1.25f)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.translateM(modelMatrix, 0, gx, sim.tierData.goalY + 5.5f, gz)
            Matrix.scaleM(modelMatrix, 0, 1.2f, 11f, 1.2f)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            if (isSummit) {
                drawEmissiveMesh(tetherMesh, mvpMatrix, 1f, 0.84f, 0.35f, 20f, 0.2f, t, false)
            } else {
                drawEmissiveMesh(tetherMesh, mvpMatrix, 0.23f, 0.96f, 0.68f, 16f, 0.2f, t, false)
            }
        }
        GLES30.glDepthMask(true)
    }

    private fun drawGiantWorm(t: Float) {
        val variant = sim.wormVariant
        val (armorR, armorG, armorB) = when (variant) {
            WormVariant.STONE -> Triple(0.98f, 0.93f, 0.86f)
            WormVariant.ARMORED -> Triple(0.76f, 0.63f, 0.65f)
            WormVariant.TWIN -> Triple(0.72f, 0.78f, 0.94f)
        }
        val isTelegraph = sim.wormAiState == WormAIState.TELEGRAPH
        val isLunge = sim.wormAiState == WormAIState.LUNGE
        val threatHeat = when {
            isLunge -> 0.20f
            isTelegraph -> 0.08f + 0.10f * (0.5f + 0.5f * sin(t * 18f))
            else -> 0f
        }

        // Build spline knots
        for (k in 0 until primaryKnots.size) {
            val frac = k.toFloat() / (primaryKnots.size - 1)
            val theta = sim.wormHeadTheta - frac * 3.85f * sim.wormCoilDir
            val breachWeave = if (k in 2..6) sin(t * 1.45f - k * 1.15f) * 1.85f else sin(t * 2.2f - k) * 0.28f
            val r = if (k == 0) {
                sim.wormHeadRadius
            } else {
                max(GameConfig.TOWER_RADIUS - 1.1f, sim.wormHeadRadius + 0.35f + sin(frac * PI.toFloat()) * 0.8f + breachWeave)
            }
            val ky = sim.wormHeadY - frac * 9.8f + cos(t * 2.3f - k * 0.85f) * (if (k == 0) 0f else 0.75f)
            primaryKnots[k][0] = sin(theta) * r
            primaryKnots[k][1] = ky
            primaryKnots[k][2] = cos(theta) * r
        }

        val segCount = 17
        val armorBulk = if (variant == WormVariant.STONE) 1.0f else 1.10f
        GLES30.glUseProgram(litProg.program)
        for (i in 0 until segCount) {
            val frac = i.toFloat() / (segCount - 1)
            val u = 0.032f + frac * 0.935f
            val uPrev = max(0f, u - 0.034f)
            MeshPrimitives.evalCatmullRom(primaryKnots, u, splinePos)
            MeshPrimitives.evalCatmullRom(primaryKnots, uPrev, splineNext)

            // Muscular neck swell near segments 1..3 tapering naturally down to the stinger tail
            val neckSwell = 1f + 0.10f * sin(min(1f, frac * 3.2f) * PI.toFloat())
            val taper = (1.02f - frac * 0.56f) * armorBulk * neckSwell
            val lengthScale = (1.46f - frac * 0.36f)
            val rollDeg = sin(t * 2.6f - i * 0.55f) * 7f

            MeshPrimitives.buildLookAtMatrix(splinePos[0], splinePos[1], splinePos[2], splineNext[0], splineNext[1], splineNext[2], lookMat)
            Matrix.rotateM(lookMat, 0, rollDeg, 0f, 0f, 1f)
            Matrix.scaleM(lookMat, 0, taper, taper, lengthScale)

            val segMesh = if (i == segCount - 1) wormTailMesh else wormSegmentMesh
            val segHeat = threatHeat * max(0f, 1f - frac * 2.4f)
            drawLitMesh(segMesh, lookMat, armorR, armorG, armorB, 0.52f, segHeat)
        }

        // Primary Articulated Leviathan Head + Curved Hinged Jaws & Mandibles + Recessed Molten Throat
        val aheadTheta = sim.wormHeadTheta + sim.wormCoilDir * 0.22f
        val aheadY = if (isLunge || isTelegraph) {
            (sim.wormHeadY + sim.wormTargetY) * 0.5f
        } else {
            sim.wormHeadY + sin(t * 2.2f) * 0.4f
        }
        drawLeviathanHead(
            primaryKnots[0][0], primaryKnots[0][1], primaryKnots[0][2],
            sin(aheadTheta) * sim.wormHeadRadius, aheadY, cos(aheadTheta) * sim.wormHeadRadius,
            sim.wormJawOpen,
            if (variant == WormVariant.ARMORED) 1.12f else 1.04f,
            armorR, armorG, armorB,
            t,
            isTelegraph,
            isLunge
        )

        // Secondary Twin Head (Tiers 12-20)
        if (variant == WormVariant.TWIN) {
            for (k in 0 until twinKnots.size) {
                val frac = k.toFloat() / (twinKnots.size - 1)
                val theta = sim.twinTheta + frac * 2.4f * sim.wormCoilDir
                val r = if (k == 0) sim.twinRadius else max(GameConfig.TOWER_RADIUS - 0.8f, sim.twinRadius + sin(t * 2f + k) * 1.1f)
                val ky = sim.twinY - frac * 5.8f + sin(t * 2.5f - k) * 0.45f
                twinKnots[k][0] = sin(theta) * r
                twinKnots[k][1] = ky
                twinKnots[k][2] = cos(theta) * r
            }
            GLES30.glUseProgram(litProg.program)
            val twinSegs = 11
            for (i in 0 until twinSegs) {
                val frac = i.toFloat() / (twinSegs - 1)
                val u = 0.035f + frac * 0.93f
                val uPrev = max(0f, u - 0.042f)
                MeshPrimitives.evalCatmullRom(twinKnots, u, splinePos)
                MeshPrimitives.evalCatmullRom(twinKnots, uPrev, splineNext)
                val taper = 0.78f - frac * 0.38f
                val lenScale = 1.24f - frac * 0.25f
                MeshPrimitives.buildLookAtMatrix(splinePos[0], splinePos[1], splinePos[2], splineNext[0], splineNext[1], splineNext[2], lookMat)
                Matrix.rotateM(lookMat, 0, sin(t * 3f - i * 0.6f) * 6f, 0f, 0f, 1f)
                Matrix.scaleM(lookMat, 0, taper, taper, lenScale)
                val segMesh = if (i == twinSegs - 1) wormTailMesh else wormSegmentMesh
                drawLitMesh(segMesh, lookMat, 0.66f, 0.72f, 0.88f, 0.52f, 0f)
            }
            val tAhead = sim.twinTheta - sim.wormCoilDir * 0.25f
            drawLeviathanHead(
                twinKnots[0][0], twinKnots[0][1], twinKnots[0][2],
                sin(tAhead) * sim.twinRadius, sim.twinY + cos(t * 2.5f) * 0.3f, cos(tAhead) * sim.twinRadius,
                sim.twinJawOpen, 0.80f, 0.66f, 0.72f, 0.88f, t, false, false
            )
        }
    }

    private fun drawLeviathanHead(
        hx: Float, hy: Float, hz: Float,
        ax: Float, ay: Float, az: Float,
        jawOpen: Float, scale: Float,
        armorR: Float, armorG: Float, armorB: Float,
        t: Float, isTelegraph: Boolean, isLunge: Boolean
    ) {
        MeshPrimitives.buildLookAtMatrix(hx, hy, hz, ax, ay, az, tempMatrix)
        Matrix.scaleM(tempMatrix, 0, scale, scale, scale)

        val headEmissive = when {
            isLunge -> 0.22f
            isTelegraph -> 0.10f + 0.10f * (0.5f + 0.5f * sin(t * 18f))
            else -> 0f
        }

        // Sculpted Armored Cranium with Brow Shields, Crown Horns & Dark Gullet
        GLES30.glUseProgram(litProg.program)
        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.scaleM(modelMatrix, 0, 1.06f, 1.04f, 1.08f)
        drawLitMesh(wormSkullMesh, modelMatrix, armorR, armorG, armorB, 0.58f, headEmissive)

        // Recessed Molten Magma Gullet (tucked INSIDE the dark jaw cavity, blazing brighter on strike)
        GLES30.glUseProgram(emissiveProg.program)
        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.translateM(modelMatrix, 0, 0f, 0.02f, 0.28f)
        val coreGrow = 1f + jawOpen * 0.28f
        Matrix.scaleM(modelMatrix, 0, 0.46f * coreGrow, 0.36f * coreGrow, 0.48f * coreGrow)
        Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
        val magmaIntensity = if (isTelegraph || isLunge) 2.25f else 1.35f + jawOpen * 0.45f
        drawEmissiveMesh(unitSphereMesh, mvpMatrix, 1f, 0.42f, 0.08f, magmaIntensity, 1f, t, true)

        // Slit Predator Eyes tucked beneath the armored brow overhang (primary + secondary lateral eyes)
        for (side in floatArrayOf(-1f, 1f)) {
            System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
            Matrix.translateM(modelMatrix, 0, side * 1.02f, 0.32f, 0.44f)
            Matrix.rotateM(modelMatrix, 0, -side * 16f, 0f, 0f, 1f)
            Matrix.rotateM(modelMatrix, 0, side * 22f, 0f, 1f, 0f)
            Matrix.scaleM(modelMatrix, 0, 0.11f, 0.075f, 0.24f)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawEmissiveMesh(unitSphereMesh, mvpMatrix, 1f, 0.42f, 0.06f, 2.0f, 1f, t, false)

            // Secondary lateral eye
            System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
            Matrix.translateM(modelMatrix, 0, side * 1.18f, 0.24f, 0.14f)
            Matrix.scaleM(modelMatrix, 0, 0.065f, 0.055f, 0.13f)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawEmissiveMesh(unitSphereMesh, mvpMatrix, 1f, 0.32f, 0.04f, 1.7f, 1f, t, false)
        }

        // Articulated Toothed Upper & Lower Jaw Beaks + Curved Serrated Lateral Pincers
        val tremble = if (isTelegraph) sin(t * 38f) * 0.08f else sin(t * 5f) * 0.025f
        val jawDeg = Math.toDegrees((0.12f + jawOpen * 0.56f + tremble).toDouble()).toFloat()

        GLES30.glUseProgram(litProg.program)
        // Upper toothed jaw
        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.translateM(modelMatrix, 0, 0f, 0.30f, 0.60f)
        Matrix.rotateM(modelMatrix, 0, -jawDeg * 0.68f, 1f, 0f, 0f)
        drawLitMesh(wormUpperJawMesh, modelMatrix, armorR, armorG, armorB, 0.54f, headEmissive * 0.5f)

        // Lower toothed jaw
        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.translateM(modelMatrix, 0, 0f, -0.24f, 0.54f)
        Matrix.rotateM(modelMatrix, 0, jawDeg * 0.92f, 1f, 0f, 0f)
        drawLitMesh(wormLowerJawMesh, modelMatrix, armorR, armorG, armorB, 0.52f, headEmissive * 0.5f)

        // Left & Right Curved Sickle Mandibles (right-handed +Y rot: +deg swings +Z toward +X)
        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.translateM(modelMatrix, 0, -0.84f, -0.02f, 0.46f)
        Matrix.rotateM(modelMatrix, 0, -jawDeg * 0.88f, 0f, 1f, 0f)
        drawLitMesh(wormMandibleLeftMesh, modelMatrix, armorR, armorG, armorB, 0.55f, headEmissive * 0.35f)

        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.translateM(modelMatrix, 0, 0.84f, -0.02f, 0.46f)
        Matrix.rotateM(modelMatrix, 0, jawDeg * 0.88f, 0f, 1f, 0f)
        drawLitMesh(wormMandibleRightMesh, modelMatrix, armorR, armorG, armorB, 0.55f, headEmissive * 0.35f)
    }

    private fun drawClimberCharacter(t: Float) {
        val wx = sin(sim.theta) * sim.radius
        val wz = cos(sim.theta) * sim.radius
        val rotDeg = Math.toDegrees(sim.rotY.toDouble()).toFloat()
        val prog = sim.progression
        val flash = if (sim.hurtFlash > 0f) 0.55f else 0f

        val runPhase = t * 11f
        val bob = when (sim.animState) {
            ClimberAnimState.RUN -> abs(sin(runPhase)) * 0.075f * sim.speedRatio
            ClimberAnimState.IDLE -> sin(t * 2.4f) * 0.015f
            else -> 0f
        }
        val torsoLeanDeg = when (sim.animState) {
            ClimberAnimState.RUN -> -14f * sim.speedRatio
            ClimberAnimState.DASH -> -24f
            ClimberAnimState.GRAPPLE -> 12f
            ClimberAnimState.MANTLE -> -20f
            ClimberAnimState.JUMP -> -10f
            ClimberAnimState.FREEFALL -> -22f + sin(t * 14f) * 7f
            else -> sin(t * 2.4f) * 1.5f
        }

        // Hierarchical leg kinematics (hip > 0 swings forward -Z, knee < 0 bends shin backward +Z)
        var hipL = 0f; var kneeL = -6f
        var hipR = 0f; var kneeR = -6f
        // Hierarchical arm kinematics (shoulder > 0 reaches forward/up -Z, elbow > 0 bends forearm forward -Z)
        var shL = 0f; var elbL = 14f
        var shR = 0f; var elbR = 14f

        when (sim.animState) {
            ClimberAnimState.RUN -> {
                val sL = sin(runPhase)
                val sR = -sL
                val sr = sim.speedRatio
                hipL = sL * 38f * sr
                hipR = sR * 38f * sr
                kneeL = if (sL > 0f) -14f * sL * sr else 54f * sL * sr
                kneeR = if (sR > 0f) -14f * sR * sr else 54f * sR * sr
                shL = -sL * 36f * sr
                shR = -sR * 36f * sr
                elbL = 44f + max(0f, -sL) * 32f * sr
                elbR = 44f + max(0f, -sR) * 32f * sr
            }
            ClimberAnimState.DASH -> {
                hipL = 44f; kneeL = -52f
                hipR = -32f; kneeR = -26f
                shL = -38f; elbL = 55f
                shR = 46f; elbR = 48f
            }
            ClimberAnimState.JUMP -> {
                hipL = 42f; kneeL = -58f
                hipR = -22f; kneeR = -28f
                shL = 96f; elbL = 32f
                shR = 84f; elbR = 36f
            }
            ClimberAnimState.GRAPPLE -> {
                hipL = 24f; kneeL = -42f
                hipR = 14f; kneeR = -34f
                shL = 82f; elbL = 44f
                shR = 138f; elbR = 18f
            }
            ClimberAnimState.MANTLE -> {
                hipL = 56f; kneeL = -76f
                hipR = 38f; kneeR = -56f
                shL = 122f; elbL = 38f
                shR = 126f; elbR = 34f
            }
            ClimberAnimState.FREEFALL -> {
                val fL = sin(t * 16f)
                hipL = fL * 36f; kneeL = -32f - max(0f, -fL) * 32f
                hipR = -fL * 36f; kneeR = -32f - max(0f, fL) * 32f
                shL = 138f + sin(t * 18f) * 24f; elbL = 24f
                shR = 138f - sin(t * 18f) * 24f; elbR = 24f
            }
            else -> {
                val breath = sin(t * 2.4f)
                hipL = 2f; kneeL = -6f
                hipR = -2f; kneeR = -6f
                shL = breath * 3f; elbL = 15f
                shR = -breath * 3f; elbR = 15f
            }
        }

        GLES30.glUseProgram(litProg.program)

        // Root pelvis matrix at ground level (sim.y + bob)
        Matrix.setIdentityM(tempMatrix, 0)
        Matrix.translateM(tempMatrix, 0, wx, sim.y + bob, wz)
        Matrix.rotateM(tempMatrix, 0, rotDeg, 0f, 1f, 0f)
        Matrix.translateM(tempMatrix, 0, 0f, 0.80f, 0f) // Pelvis pivot

        // 1. Articulated Legs (Thighs + Knees + Contoured Tiered Boots)
        val (bootR, bootG, bootB) = when {
            prog.bootsTier >= 3 -> Triple(0.95f, 0.96f, 1.00f)
            prog.bootsTier == 2 -> Triple(0.94f, 0.74f, 0.30f)
            else -> Triple(0.56f, 0.36f, 0.24f)
        }
        val bootGlow = if (prog.bootsTier >= 3) max(flash, 0.08f) else flash

        fun drawLeg(sideX: Float, hipDeg: Float, kneeDeg: Float) {
            System.arraycopy(tempMatrix, 0, lookMat, 0, 16)
            Matrix.translateM(lookMat, 0, sideX, 0f, 0f)
            Matrix.rotateM(lookMat, 0, hipDeg, 1f, 0f, 0f)
            drawLitMesh(climberThighMesh, lookMat, 1f, 1f, 1f, 0.55f, flash)

            System.arraycopy(lookMat, 0, modelMatrix, 0, 16)
            Matrix.translateM(modelMatrix, 0, 0f, -0.38f, 0f)
            Matrix.rotateM(modelMatrix, 0, kneeDeg, 1f, 0f, 0f)
            drawLitMesh(climberShinBootMesh, modelMatrix, bootR, bootG, bootB, 0.65f, bootGlow)
        }
        drawLeg(-0.11f, hipL, kneeL)
        drawLeg(0.11f, hipR, kneeR)

        // 2. Torso with Athletic Forward Lean (+ Pack, Harness & Belt)
        Matrix.rotateM(tempMatrix, 0, torsoLeanDeg, 1f, 0f, 0f)
        drawLitMesh(climberTorsoMesh, tempMatrix, 1f, 1f, 1f, 0.58f, flash)

        // Climbing Pickaxe at right hip (when Axes Tier >= 2)
        if (prog.axesTier >= 2) {
            val axeR = if (prog.axesTier >= 3) 0.28f else 0.78f
            val axeG = if (prog.axesTier >= 3) 0.96f else 0.82f
            val axeB = if (prog.axesTier >= 3) 0.74f else 0.88f
            System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
            Matrix.translateM(modelMatrix, 0, 0.22f, 0.08f, 0.03f)
            Matrix.rotateM(modelMatrix, 0, 22f, 1f, 0f, 0f)
            Matrix.scaleM(modelMatrix, 0, 0.055f, 0.42f, 0.055f)
            drawLitMesh(unitBoxMesh, modelMatrix, 0.42f, 0.26f, 0.14f, 0.4f, flash)

            System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
            Matrix.translateM(modelMatrix, 0, 0.22f, -0.08f, -0.02f)
            Matrix.rotateM(modelMatrix, 0, 22f, 1f, 0f, 0f)
            Matrix.scaleM(modelMatrix, 0, 0.045f, 0.07f, 0.24f)
            drawLitMesh(unitBoxMesh, modelMatrix, axeR, axeG, axeB, 0.8f, flash)
        }

        // 3. Flowing Crimson/Amber Explorer Scarf attached at collar
        val scarfWind = (sim.animState == ClimberAnimState.RUN || sim.animState == ClimberAnimState.DASH || sim.animState == ClimberAnimState.FREEFALL)
        val scarfPitch = if (scarfWind) -8f + sin(t * 14f) * 9f else 10f + sin(t * 4.5f) * 4f
        val scarfYaw = cos(t * 7.5f) * 8f
        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.translateM(modelMatrix, 0, 0f, 0.64f, 0.11f)
        Matrix.rotateM(modelMatrix, 0, scarfPitch, 1f, 0f, 0f)
        Matrix.rotateM(modelMatrix, 0, scarfYaw, 0f, 1f, 0f)
        drawLitMesh(climberScarfMesh, modelMatrix, 1f, 1f, 1f, 0.62f, flash)

        // 4. Sculpted Head (Jawline, Nose, Eyes, Hair & Brass Goggles)
        System.arraycopy(tempMatrix, 0, modelMatrix, 0, 16)
        Matrix.translateM(modelMatrix, 0, 0f, 0.68f, 0f)
        Matrix.rotateM(modelMatrix, 0, -torsoLeanDeg * 0.65f, 1f, 0f, 0f)
        drawLitMesh(climberHeadMesh, modelMatrix, 1f, 1f, 1f, 0.56f, flash)

        // 5. Articulated Arms + Wrist Grapple Winch
        fun drawArm(sideX: Float, shoulderDeg: Float, elbowDeg: Float, hasGrapple: Boolean) {
            System.arraycopy(tempMatrix, 0, lookMat, 0, 16)
            Matrix.translateM(lookMat, 0, sideX, 0.56f, 0f)
            Matrix.rotateM(lookMat, 0, shoulderDeg, 1f, 0f, 0f)
            drawLitMesh(climberUpperArmMesh, lookMat, 1f, 1f, 1f, 0.55f, flash)

            System.arraycopy(lookMat, 0, modelMatrix, 0, 16)
            Matrix.translateM(modelMatrix, 0, 0f, -0.28f, 0f)
            Matrix.rotateM(modelMatrix, 0, elbowDeg, 1f, 0f, 0f)
            drawLitMesh(climberForearmMesh, modelMatrix, 1f, 1f, 1f, 0.55f, flash)

            if (hasGrapple) {
                val gR = if (prog.grappleTier >= 3) 1.0f else 0.85f
                val gG = if (prog.grappleTier >= 3) 0.84f else 0.66f
                val gB = if (prog.grappleTier >= 3) 0.28f else 0.28f
                Matrix.translateM(modelMatrix, 0, 0.02f, -0.20f, -0.04f)
                Matrix.scaleM(modelMatrix, 0, 0.085f, 0.09f, 0.10f)
                drawLitMesh(unitBoxMesh, modelMatrix, gR, gG, gB, 0.85f, flash)
            }
        }
        drawArm(-0.275f, shL, elbL, false)
        drawArm(0.275f, shR, elbR, prog.grappleTier >= 2)
    }

    private fun drawLitMesh(
        mesh: GpuMesh,
        model: FloatArray,
        r: Float, g: Float, b: Float,
        rimStrength: Float,
        emissiveBoost: Float,
        alpha: Float = 1f
    ) {
        Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, model, 0)
        GLES30.glUniformMatrix4fv(litProg.uMVP, 1, false, mvpMatrix, 0)
        GLES30.glUniformMatrix4fv(litProg.uModel, 1, false, model, 0)
        GLES30.glUniform3f(litProg.uTint, r, g, b)
        GLES30.glUniform1f(litProg.uRimStrength, rimStrength)
        GLES30.glUniform1f(litProg.uEmissiveBoost, emissiveBoost)
        GLES30.glUniform1f(litProg.uAlpha, alpha)
        mesh.draw()
    }

    private fun drawEmissiveMesh(
        mesh: GpuMesh,
        mvp: FloatArray,
        r: Float, g: Float, b: Float,
        intensity: Float,
        alpha: Float,
        time: Float,
        magmaNoise: Boolean
    ) {
        GLES30.glUniformMatrix4fv(emissiveProg.uMVP, 1, false, mvp, 0)
        GLES30.glUniform3f(emissiveProg.uColorOverride, r, g, b)
        GLES30.glUniform1f(emissiveProg.uIntensity, intensity)
        GLES30.glUniform1f(emissiveProg.uAlpha, alpha)
        GLES30.glUniform1f(emissiveProg.uTime, time)
        GLES30.glUniform1f(emissiveProg.uMagmaNoise, if (magmaNoise) 1f else 0f)
        mesh.draw()
    }

    private fun buildTierBatches(tierData: TowerTierData): StaticTierBatches {
        val shaftHeight = max(58f, tierData.goalY - tierData.baseY + 46f)
        val shaftCenterY = tierData.baseY + shaftHeight * 0.5f - 22f
        val shaftBottomY = shaftCenterY - shaftHeight * 0.5f
        val shaftTopY = shaftCenterY + shaftHeight * 0.5f

        val mortarBuilder = MeshBatchBuilder()
        val bricksBuilder = MeshBatchBuilder()
        val slabsBuilder = MeshBatchBuilder()
        val alcoveInteriorBuilder = MeshBatchBuilder()
        val alcoveRunesBuilder = MeshBatchBuilder()
        val crumbleMeshes = HashMap<String, GpuMesh>()

        val unitBox = MeshPrimitives.createBox(1f, 1f, 1f, Color.WHITE)
        val beveledBrick = ArchitectureMeshFactory.createBeveledBrickMesh()
        val beveledStone = ArchitectureMeshFactory.createBeveledWedgeStone(1f, 1f, 1f, 1f, Color.WHITE)
        val voussoirStone = ArchitectureMeshFactory.createBeveledWedgeStone(0.68f, 1.06f, 1f, 1f, Color.WHITE)
        val carvedCorbel = ArchitectureMeshFactory.createCarvedCorbelMesh(Color.parseColor("#988367"))
        val mat = FloatArray(16)
        val parentMat = FloatArray(16)
        val childMat = FloatArray(16)

        // 1. Mortar Core Bands (leaving alcove openings carved out)
        val sortedAlcoves = tierData.alcoves.sortedBy { it.y }
        var cursorY = shaftBottomY
        fun addMortarBand(y0: Float, y1: Float, tStart: Float, tLen: Float) {
            if (y1 <= y0 + 0.05f) return
            val cyl = MeshPrimitives.createCylinder(
                GameConfig.TOWER_RADIUS - 0.24f,
                GameConfig.TOWER_RADIUS - 0.24f,
                y1 - y0,
                24,
                tStart,
                tLen,
                false,
                Color.parseColor("#4a3e31")
            )
            Matrix.setIdentityM(mat, 0)
            Matrix.translateM(mat, 0, 0f, (y0 + y1) * 0.5f, 0f)
            mortarBuilder.addTransformed(cyl, mat)
        }
        for (a in sortedAlcoves) {
            val cutBot = max(cursorY, a.y - 0.08f)
            val cutTop = min(shaftTopY, a.y + a.height + 0.16f)
            addMortarBand(cursorY, cutBot, 0f, (PI * 2.0).toFloat())
            val halfOpen = kotlin.math.asin(min(0.92f, (a.width * 0.5f + 0.14f) / GameConfig.TOWER_RADIUS))
            addMortarBand(cutBot, cutTop, a.theta + halfOpen, (PI * 2.0).toFloat() - halfOpen * 2f)
            cursorY = max(cursorY, cutTop)
        }
        addMortarBand(cursorY, shaftTopY, 0f, (PI * 2.0).toFloat())

        // 2. Staggered 3D Beveled Ashlar Tower Bricks
        for (b in tierData.bricks) {
            Matrix.setIdentityM(mat, 0)
            Matrix.translateM(mat, 0, sin(b.theta) * b.radius, b.y, cos(b.theta) * b.radius)
            Matrix.rotateM(mat, 0, Math.toDegrees((b.theta + b.yawJitter).toDouble()).toFloat(), 0f, 1f, 0f)
            Matrix.rotateM(mat, 0, Math.toDegrees(b.pitch.toDouble()).toFloat(), 1f, 0f, 0f)
            Matrix.rotateM(mat, 0, Math.toDegrees(b.roll.toDouble()).toFloat(), 0f, 0f, 1f)
            Matrix.scaleM(mat, 0, b.scaleX, b.scaleY, b.scaleZ)
            bricksBuilder.addTransformed(beveledBrick, mat, b.colorInt)
        }

        // 2b. Horizontal Molded Sandstone Ring Cornices / String Courses wrapping the tower shaft
        val beltTop = tierData.goalY + 6.5f
        var beltY = tierData.baseY - 4.2f
        val beltSteps = 16
        val twoPi = (PI * 2.0).toFloat()
        val beltArcStep = twoPi / beltSteps
        while (beltY <= beltTop) {
            for (sIdx in 0 until beltSteps) {
                val segTheta = (sIdx + 0.5f) * beltArcStep
                val hitsAlcove = tierData.alcoves.any { a ->
                    val halfAng = kotlin.math.asin(min(0.92f, (a.width * 0.5f + 0.55f) / GameConfig.TOWER_RADIUS))
                    val dAng = abs(com.example.game.TowerGenerator.wrapAngleDelta(segTheta - a.theta))
                    dAng < halfAng + beltArcStep * 0.5f && beltY > a.y - 0.5f && beltY < a.y + a.height + 0.55f
                }
                if (hitsAlcove) continue
                val beltArc = ArchitectureMeshFactory.createCorniceBalconyMesh(
                    GameConfig.TOWER_RADIUS - 0.12f,
                    GameConfig.TOWER_RADIUS + 0.36f,
                    beltArcStep * 1.02f,
                    0.34f,
                    2,
                    Color.parseColor("#ccb58e"),
                    Color.parseColor("#927b5d")
                )
                Matrix.setIdentityM(mat, 0)
                Matrix.translateM(mat, 0, 0f, beltY, 0f)
                Matrix.rotateM(mat, 0, Math.toDegrees(segTheta.toDouble()).toFloat(), 0f, 1f, 0f)
                slabsBuilder.addTransformed(beltArc, mat)
            }
            beltY += 9.5f
        }

        // 3. Cornice Balconies, Carved Corbels, Detailed Archways & Crumble Meshes
        for (plat in tierData.platforms) {
            if (plat.kind == PlatformKind.CRUMBLE) {
                crumbleMeshes[plat.id] = buildSingleCrumbleMesh(plat, carvedCorbel)
                continue
            }
            Matrix.setIdentityM(parentMat, 0)
            Matrix.translateM(parentMat, 0, 0f, plat.y, 0f)
            Matrix.rotateM(parentMat, 0, Math.toDegrees(plat.theta.toDouble()).toFloat(), 0f, 1f, 0f)

            val isSanctuary = plat.kind == PlatformKind.SANCTUARY
            val slabRaw = ArchitectureMeshFactory.createCorniceBalconyMesh(
                plat.innerRadius,
                plat.outerRadius - 0.08f,
                plat.arcSpan,
                max(0.34f, plat.thickness - 0.12f),
                10,
                if (isSanctuary) Color.parseColor("#dfd0b0") else Color.parseColor("#ccb690"),
                if (isSanctuary) Color.parseColor("#ad9776") else Color.parseColor("#968062")
            )
            Matrix.setIdentityM(childMat, 0)
            Matrix.translateM(childMat, 0, 0f, -0.02f, 0f)
            Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
            slabsBuilder.addTransformed(slabRaw, mat)

            val nCorb = max(1, plat.corbelCount)
            val corbSpan = plat.arcSpan * 0.74f
            for (i in 0 until nCorb) {
                val a = if (nCorb == 1) 0f else -corbSpan * 0.5f + (corbSpan * i) / (nCorb - 1)
                val r = GameConfig.TOWER_RADIUS + 0.06f
                Matrix.setIdentityM(childMat, 0)
                Matrix.translateM(childMat, 0, sin(a) * r, -plat.thickness + 0.04f, cos(a) * r)
                Matrix.rotateM(childMat, 0, Math.toDegrees(a.toDouble()).toFloat(), 0f, 1f, 0f)
                Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
                slabsBuilder.addTransformed(carvedCorbel, mat)
            }

            if (plat.hasArchway) {
                val archA = plat.theta + plat.archOffsetAngle
                ArchitectureMeshFactory.appendDetailedArchway(
                    bricksBuilder,
                    sin(archA) * (GameConfig.TOWER_RADIUS + 1.18f),
                    plat.y,
                    cos(archA) * (GameConfig.TOWER_RADIUS + 1.18f),
                    archA + PI.toFloat() / 2f,
                    beveledStone,
                    voussoirStone,
                    isSanctuaryGate = false
                )
            }
        }

        // Sanctuary Gate Archway
        ArchitectureMeshFactory.appendDetailedArchway(
            bricksBuilder,
            sin(tierData.goalTheta) * (GameConfig.TOWER_RADIUS + 1.25f),
            tierData.goalY,
            cos(tierData.goalTheta) * (GameConfig.TOWER_RADIUS + 1.25f),
            tierData.goalTheta,
            beveledStone,
            voussoirStone,
            isSanctuaryGate = true
        )

        // 4. Recessed Emerald Safe Alcoves, Wedge Voussoir Portals & Runes
        for (a in tierData.alcoves) {
            val clearW = a.width
            val halfW = clearW * 0.5f
            val depth = a.depth
            val archRise = 1.05f
            val springY = a.height - archRise

            Matrix.setIdentityM(parentMat, 0)
            Matrix.translateM(parentMat, 0, sin(a.theta) * GameConfig.TOWER_RADIUS, a.y, cos(a.theta) * GameConfig.TOWER_RADIUS)
            Matrix.rotateM(parentMat, 0, Math.toDegrees(a.theta.toDouble()).toFloat(), 0f, 1f, 0f)

            fun pushInterior(px: Float, py: Float, pz: Float, sx: Float, sy: Float, sz: Float, colHex: String = "#352d25") {
                Matrix.setIdentityM(childMat, 0)
                Matrix.translateM(childMat, 0, px, py, pz)
                Matrix.scaleM(childMat, 0, sx, sy, sz)
                Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
                alcoveInteriorBuilder.addTransformed(beveledStone, mat, Color.parseColor(colHex))
            }
            pushInterior(0f, -0.11f, -depth * 0.36f, clearW + 0.65f, 0.23f, depth + 0.92f, "#43382e")
            pushInterior(-(halfW + 0.14f), springY * 0.5f + 0.25f, -depth * 0.56f, 0.32f, springY + 0.6f, depth + 0.56f)
            pushInterior(halfW + 0.14f, springY * 0.5f + 0.25f, -depth * 0.56f, 0.32f, springY + 0.6f, depth + 0.56f)
            pushInterior(0f, a.height * 0.5f + 0.15f, -(depth + 0.14f), clearW + 0.72f, a.height + 0.65f, 0.28f, "#2d251f")
            pushInterior(0f, a.height + 0.12f, -depth * 0.45f, clearW + 0.65f, 0.32f, depth + 0.9f)

            fun pushRune(px: Float, py: Float, pz: Float, sx: Float, sy: Float, sz: Float, rz: Float = 0f) {
                Matrix.setIdentityM(childMat, 0)
                Matrix.translateM(childMat, 0, px, py, pz)
                if (rz != 0f) Matrix.rotateM(childMat, 0, rz, 0f, 0f, 1f)
                Matrix.scaleM(childMat, 0, sx, sy, sz)
                Matrix.multiplyMM(mat, 0, parentMat, 0, childMat, 0)
                alcoveRunesBuilder.addTransformed(unitBox, mat, Color.WHITE)
            }
            pushRune(0f, 0.02f, 0.24f, clearW - 0.12f, 0.04f, 0.12f)
            pushRune(-0.96f, 1.32f, -(depth - 0.018f), 0.08f, 1.85f, 0.06f)
            pushRune(0.96f, 1.32f, -(depth - 0.018f), 0.08f, 1.85f, 0.06f)
            pushRune(0f, 2.28f, -(depth - 0.026f), 1.98f, 0.08f, 0.06f)
            pushRune(0f, 1.45f, -(depth - 0.034f), 0.46f, 0.46f, 0.06f, 45f)
            pushRune(-(halfW + 0.02f), springY * 0.52f, 0.34f, 0.08f, springY - 0.32f, 0.08f)
            pushRune(halfW + 0.02f, springY * 0.52f, 0.34f, 0.08f, springY - 0.32f, 0.08f)
            pushRune(0f, springY + archRise + 0.28f, 0.5f, 0.24f, 0.24f, 0.1f, 45f)

            ArchitectureMeshFactory.appendDetailedAlcoveFrame(
                bricksBuilder,
                parentMat,
                halfW,
                springY,
                archRise,
                beveledStone,
                voussoirStone
            )
        }

        return StaticTierBatches(
            mortarMesh = GpuMesh(mortarBuilder.build()),
            bricksMesh = GpuMesh(bricksBuilder.build()),
            slabsMesh = GpuMesh(slabsBuilder.build()),
            alcoveInteriorMesh = GpuMesh(alcoveInteriorBuilder.build()),
            alcoveRunesMesh = GpuMesh(alcoveRunesBuilder.build()),
            crumbleMeshes = crumbleMeshes
        )
    }

    private fun buildSingleCrumbleMesh(
        plat: PlatformData,
        carvedCorbel: RawMesh
    ): GpuMesh {
        val builder = MeshBatchBuilder()
        val slab = ArchitectureMeshFactory.createCorniceBalconyMesh(
            plat.innerRadius,
            plat.outerRadius - 0.08f,
            plat.arcSpan,
            max(0.32f, plat.thickness - 0.14f),
            8,
            Color.parseColor("#b57850"),
            Color.parseColor("#855336")
        )
        val mat = FloatArray(16)
        Matrix.setIdentityM(mat, 0)
        builder.addTransformed(slab, mat)
        val n = max(1, plat.corbelCount)
        val span = plat.arcSpan * 0.72f
        for (i in 0 until n) {
            val a = if (n == 1) 0f else -span * 0.5f + (span * i) / (n - 1)
            Matrix.setIdentityM(mat, 0)
            Matrix.translateM(mat, 0, sin(a) * (GameConfig.TOWER_RADIUS + 0.06f), -plat.thickness + 0.04f, cos(a) * (GameConfig.TOWER_RADIUS + 0.06f))
            Matrix.rotateM(mat, 0, Math.toDegrees(a.toDouble()).toFloat(), 0f, 1f, 0f)
            builder.addTransformed(carvedCorbel, mat, Color.parseColor("#d4a082"))
        }
        return GpuMesh(builder.build())
    }
}
