package expo.modules.utopianearby

import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.ParcelUuid
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.concurrent.thread

// Your devices nearby (packages/sync/nearbyHere.ts), as modules/utopia-nearby/ios/Nearby.swift does it on Apple: NsdManager
// _utopia._tcp with the rotating tag in its TXT record, a TCP socket carrying JSON lines, and Bluetooth LE advertising the
// Utopia service UUID plus the tag as a second UUID (in the scan response). Holds no keys: tags and lines are opaque here.
/** An iPhone's packet has no room for the tag's UUID: its first 6 bytes are its 8-letter name (Nearby.swift). */
internal fun tagNamed(name: String?): String? {
  if (name?.length != 8) return null
  val b = runCatching { java.util.Base64.getDecoder().decode(name) }.getOrNull() ?: return null
  return if (b.size == 6) b.joinToString("") { "%02x".format(it) } else null
}

class UtopiaNearbyModule : Module() {
  private val type = "_utopia._tcp"
  private val service = ParcelUuid.fromString("6F1B2C3D-0A5E-4E7B-9C1D-7574F0A1B2C3")
  private val ctx get() = appContext.reactContext ?: throw IllegalStateException("No context")
  private val nsd get() = ctx.getSystemService(Context.NSD_SERVICE) as NsdManager
  private val resolving = Executors.newSingleThreadExecutor() // NsdManager resolves one service at a time
  // Not compiled, not run (lane PAIR). One writer per connection: a peer that stops reading holds up only its own.
  // It is known before its socket is connected, and connecting is the writer's first job: lines sent meanwhile wait behind it.
  private class Conn(val socket: Socket, val incoming: Boolean) {
    val writer = Executors.newSingleThreadExecutor() // lines go out in order, and a close after the lines before it
    @Volatile var sent = false // the app has answered on it
  }
  private val closer = Executors.newSingleThreadScheduledExecutor()
  private val conns = ConcurrentHashMap<String, Conn>()
  private val peers = ConcurrentHashMap<String, Pair<InetAddress, Int>>()
  private var server: ServerSocket? = null
  private var name = ""
  private var reg: NsdManager.RegistrationListener? = null
  private var disc: NsdManager.DiscoveryListener? = null
  private var adv: AdvertiseCallback? = null
  private var scan: ScanCallback? = null

  private fun emit(kind: String, body: Map<String, Any?>) = sendEvent("nearby", body + ("kind" to kind))

  override fun definition() = ModuleDefinition {
    Name("UtopiaNearby")
    Events("nearby")
    OnDestroy { stop() }
    Function("start") { tag: String?, pair: String?, ble: Boolean -> start(tag, pair, ble) }
    Function("stop") { stop() }
    Function("connect") { id: String ->
      val p = peers[id] ?: return@Function null
      val conn = UUID.randomUUID().toString()
      out(conn, java.net.InetSocketAddress(p.first, p.second)) {}
      conn
    }
    Function("dial") { host: String, port: Int -> // a paired device's remembered address (the page dials only those; the same handshake proves who answers)
      if (port !in 1..65535) return@Function null
      val conn = UUID.randomUUID().toString()
      out(conn, java.net.InetSocketAddress.createUnresolved(host, port)) { emit("addr", mapOf("conn" to conn, "addr" to addr(it.inetAddress, port))) }
      conn
    }
    Function("send") { conn: String, line: String ->
      val c = conns[conn] ?: return@Function
      c.sent = true
      write(c) { try { c.socket.getOutputStream().apply { write((line + "\n").toByteArray()); flush() } } catch (e: Exception) { drop(conn) } }
    }
    Function("close") { conn: String -> close(conn) }
  }

  private fun start(tag: String?, pair: String?, ble: Boolean) {
    stop()
    name = "u" + UUID.randomUUID().toString().replace("-", "").take(12) // fresh each time: nothing stays the same for long
    val ss = ServerSocket(0).also { server = it }
    thread { try { while (true) adopt(UUID.randomUUID().toString(), ss.accept(), true) } catch (e: Exception) {} }
    val info = NsdServiceInfo().apply {
      serviceName = name; serviceType = type; port = ss.localPort
      tag?.let { setAttribute("t", it) }; pair?.let { setAttribute("p", it.take(60)) }
    }
    reg = object : NsdManager.RegistrationListener {
      override fun onServiceRegistered(i: NsdServiceInfo) { name = i.serviceName } // may be renamed on a clash
      override fun onRegistrationFailed(i: NsdServiceInfo, code: Int) { emit("error", mapOf("message" to "mDNS register failed $code")) }
      override fun onServiceUnregistered(i: NsdServiceInfo) {}
      override fun onUnregistrationFailed(i: NsdServiceInfo, code: Int) {}
    }.also { nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, it) }
    disc = object : NsdManager.DiscoveryListener {
      override fun onServiceFound(i: NsdServiceInfo) { if (i.serviceName != name) resolving.execute { runCatching { resolve(i) } } } // it throws for one found as Utopia goes away
      override fun onServiceLost(i: NsdServiceInfo) { peers.remove(i.serviceName); emit("lost", mapOf("id" to i.serviceName)) }
      override fun onDiscoveryStarted(t: String) {}
      override fun onDiscoveryStopped(t: String) {}
      override fun onStartDiscoveryFailed(t: String, code: Int) { emit("error", mapOf("message" to "mDNS browse failed $code")) }
      override fun onStopDiscoveryFailed(t: String, code: Int) {}
    }.also { nsd.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, it) }
    if (ble) bleStart(tag)
  }

  @Suppress("DEPRECATION") // resolveService: the newer callback API is 34+, and this one still works there
  private fun resolve(i: NsdServiceInfo) {
    val done = java.util.concurrent.CountDownLatch(1)
    nsd.resolveService(i, object : NsdManager.ResolveListener {
      override fun onResolveFailed(s: NsdServiceInfo, code: Int) { done.countDown() }
      override fun onServiceResolved(s: NsdServiceInfo) {
        val host = s.host
        if (host != null) {
          peers[s.serviceName] = host to s.port
          val a = s.attributes
          emit("peer", mapOf("id" to s.serviceName, "via" to "lan", "addr" to addr(host, s.port), "tag" to a["t"]?.let { String(it) }, "pair" to a["p"]?.let { String(it) }))
        }
        done.countDown()
      }
    })
    done.await(10, java.util.concurrent.TimeUnit.SECONDS)
  }

  private fun addr(a: InetAddress, port: Int): String {
    val h = (a.hostAddress ?: "").substringBefore('%')
    return if (h.contains(':')) "[$h]:$port" else "$h:$port"
  }

  private fun out(conn: String, to: java.net.InetSocketAddress, up: (Socket) -> Unit) {
    val c = Conn(Socket(), false)
    conns[conn] = c
    write(c) {
      try {
        c.socket.connect(if (to.isUnresolved) java.net.InetSocketAddress(to.hostString, to.port) else to, 5000)
        up(c.socket)
        listen(conn, c)
      } catch (e: Exception) { drop(conn) }
    }
  }

  private fun adopt(conn: String, s: Socket, incoming: Boolean) {
    if (incoming && conns.values.count { it.incoming } >= 8) { try { s.close() } catch (e: Exception) {}; return }
    val c = Conn(s, incoming)
    conns[conn] = c
    if (incoming) emit("conn", mapOf("conn" to conn))
    listen(conn, c)
  }
  private fun listen(conn: String, c: Conn) {
    thread {
      try { read(c) { emit("line", mapOf("conn" to conn, "line" to it)) } } catch (e: Exception) {}
      drop(conn)
    }
  }
  // Lines in, up to 64 KB each on a connection that came in and has had no answer yet, else 64 MB; a longer one ends it.
  private fun read(c: Conn, line: (String) -> Unit) {
    val input = c.socket.getInputStream()
    val buf = ByteArray(1 shl 16)
    val held = java.io.ByteArrayOutputStream()
    while (true) {
      val n = input.read(buf)
      if (n < 0) return
      var from = 0
      for (i in 0 until n) if (buf[i] == '\n'.code.toByte()) {
        held.write(buf, from, i - from)
        line(held.toString("UTF-8"))
        held.reset()
        from = i + 1
      }
      held.write(buf, from, n - from)
      if (held.size() > (if (c.incoming && !c.sent) 1 shl 16 else 64 shl 20)) return
    }
  }
  private fun write(c: Conn, job: () -> Unit) { try { c.writer.execute(job) } catch (e: java.util.concurrent.RejectedExecutionException) {} }
  // After the lines before it; a write that is stuck is cut off after 5 s.
  private fun close(conn: String) {
    val c = conns[conn] ?: return
    write(c) { drop(conn) }
    closer.schedule({ drop(conn) }, 5, java.util.concurrent.TimeUnit.SECONDS)
  }
  private fun drop(conn: String) {
    val c = conns.remove(conn) ?: return
    try { c.socket.close() } catch (e: Exception) {}
    c.writer.shutdown()
    emit("closed", mapOf("conn" to conn))
  }

  @SuppressLint("MissingPermission") // the page asks for Bluetooth first; without it this throws and only Wi-Fi is used
  private fun bleStart(tag: String?) {
    val bt = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager).adapter ?: return
    try {
      if (tag != null && tag.length == 32) {
        val t = ParcelUuid.fromString(tag.chunked(4).let { "${it[0]}${it[1]}-${it[2]}-${it[3]}-${it[4]}-${it[5]}${it[6]}${it[7]}" })
        adv = object : AdvertiseCallback() {}
        bt.bluetoothLeAdvertiser?.startAdvertising(
          AdvertiseSettings.Builder().setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_BALANCED).setConnectable(false).build(),
          AdvertiseData.Builder().addServiceUuid(service).build(),
          AdvertiseData.Builder().addServiceUuid(t).build(), adv)
      }
      scan = object : ScanCallback() {
        override fun onScanResult(type: Int, r: ScanResult) {
          val rec = r.scanRecord ?: return
          val t = rec.serviceUuids?.firstOrNull { it != service }?.toString()?.replace("-", "")?.lowercase() ?: tagNamed(rec.deviceName) ?: return
          emit("peer", mapOf("id" to r.device.address, "via" to "ble", "tag" to t))
        }
      }
      bt.bluetoothLeScanner?.startScan(listOf(ScanFilter.Builder().setServiceUuid(service).build()), ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_POWER).build(), scan)
    } catch (e: SecurityException) { emit("error", mapOf("message" to "Bluetooth not allowed")) }
  }

  @SuppressLint("MissingPermission")
  private fun stop() {
    reg?.let { try { nsd.unregisterService(it) } catch (e: Exception) {} }; reg = null
    disc?.let { try { nsd.stopServiceDiscovery(it) } catch (e: Exception) {} }; disc = null
    val bt = try { (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager).adapter } catch (e: Exception) { null }
    try { adv?.let { bt?.bluetoothLeAdvertiser?.stopAdvertising(it) }; scan?.let { bt?.bluetoothLeScanner?.stopScan(it) } } catch (e: Exception) {}
    adv = null; scan = null
    try { server?.close() } catch (e: Exception) {}; server = null
    conns.keys.toList().forEach(::close); peers.clear()
  }
}
