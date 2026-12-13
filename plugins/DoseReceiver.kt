package com.medifill.app

import android.app.*
import android.content.*
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

class DosePackage : ReactPackage {
  override fun createNativeModules(ctx: ReactApplicationContext): List<NativeModule> = listOf(DoseModule(ctx), LabelScanner(ctx))
  override fun createViewManagers(ctx: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class DoseModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "MediFillAlarms"
  @ReactMethod fun update(profile: String, plan: String) = DoseReceiver.update(ctx, profile, plan)
  @ReactMethod fun clear() = DoseReceiver.clear(ctx)
  @ReactMethod fun settings() {
    if (Build.VERSION.SDK_INT >= 31) {
      val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + ctx.packageName))
      try { ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
      catch (_: ActivityNotFoundException) {
        ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, intent.data).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
  }
}

// Keep one pending alarm across all profiles instead of hundreds of individual
// five-minute notifications. The receiver runs without a JS runtime.
class DoseReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    schedule(ctx, intent.action == FIRE)
  }

  companion object {
    private const val FIRE = "com.medifill.app.DOSE"
    private const val INTERVAL = 300000L
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("dosePlans", Context.MODE_PRIVATE)
    private fun alarm(ctx: Context) = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    private fun tray(ctx: Context) = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    private fun operation(ctx: Context) = PendingIntent.getBroadcast(ctx, 71,
      Intent(ctx, DoseReceiver::class.java).setAction(FIRE), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    @Synchronized fun clear(ctx: Context) {
      prefs(ctx).edit().clear().apply()
      alarm(ctx).cancel(operation(ctx))
      tray(ctx).cancelAll()
    }

    @Synchronized fun update(ctx: Context, profile: String, plan: String) {
      val store = prefs(ctx)
      val old = store.getString(profile, null)
      val next = JSONObject(plan)
      val slots = next.getJSONArray("slots")
      val oldSlots = old?.let { JSONObject(it).getJSONArray("slots") }
      val oldIds = if (oldSlots == null) emptySet<String>() else
        (0 until oldSlots.length()).map { oldSlots.getJSONObject(it).getString("id") }.toSet()
      val now = Calendar.getInstance()
      val minute = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
      val day = dayIndex(now.timeInMillis)
      for (i in 0 until slots.length()) {
        val slot = slots.getJSONObject(i)
        val id = slot.getString("id")
        if (id !in oldIds && slot.getInt("start") == minute &&
            (day - slot.getLong("anchor")) % slot.getInt("days") == 0L &&
            next.getJSONObject("taken").optString(id).isEmpty()) {
          show(ctx, profile + id, next, slot, false)
        }
      }
      val ids = (0 until slots.length()).map { slots.getJSONObject(it).getString("id") }.toSet()
      if (old != null) {
        val previous = JSONObject(old).getJSONArray("slots")
        for (i in 0 until previous.length()) {
          val id = previous.getJSONObject(i).getString("id")
          if (!ids.contains(id) || next.getJSONObject("taken").optString(id).isNotEmpty())
            tray(ctx).cancel(profile + id, 1)
        }
      }
      if (slots.length() == 0) store.edit().remove(profile).apply()
      else store.edit().putString(profile, plan).apply()
      schedule(ctx, false)
    }

    // Calendar day index in local time, independent of daylight-saving offsets.
    private fun dayIndex(at: Long) = (at + java.util.TimeZone.getDefault().getOffset(at)) / 86400000L
    @Synchronized fun schedule(ctx: Context, firing: Boolean) {
      val store = prefs(ctx)
      val now = System.currentTimeMillis()
      val previous = store.getLong("pending", Long.MAX_VALUE)
      var earliest = Long.MAX_VALUE
      val today = dayIndex(now)
      val calendar = Calendar.getInstance()
      for ((profile, raw) in store.all) {
        if (raw !is String) continue
        val plan = JSONObject(raw)
        val slots = plan.getJSONArray("slots")
        for (i in 0 until slots.length()) {
          val slot = slots.getJSONObject(i)
          val id = slot.getString("id")
          val interval = slot.getInt("days")
          val start = slot.getInt("start")
          val end = slot.getInt("end")
          for (offset in 0..interval) {
            val day = today + offset
            if (day > slot.getLong("expiry")) break
            if ((day - slot.getLong("anchor")) % interval != 0L) continue
            if (day == plan.getLong("date") && plan.getJSONObject("taken").optString(id).isNotEmpty()) continue
            calendar.timeInMillis = now
            calendar.add(Calendar.DAY_OF_MONTH, offset)
            calendar.set(Calendar.HOUR_OF_DAY, start / 60)
            calendar.set(Calendar.MINUTE, start % 60)
            calendar.set(Calendar.SECOND, 0)
            calendar.set(Calendar.MILLISECOND, 0)
            val due = calendar.timeInMillis
            calendar.set(Calendar.HOUR_OF_DAY, end / 60)
            calendar.set(Calendar.MINUTE, end % 60)
            val limit = calendar.timeInMillis
            if (now >= limit) continue
            var at = due
            if (now >= due) {
              val latest = due + ((now - due) / INTERVAL) * INTERVAL
              if (firing && latest >= previous) {
                show(ctx, profile + id, plan, slot, latest > due)
              }
              at = latest + INTERVAL
            }
            if (at < limit) {
              earliest = minOf(earliest, at)
              break
            }
          }
        }
      }
      // Preserve a due alarm if the app re-synced just as it was firing.
      if (!firing && previous <= now && now - previous < 60000L && earliest != Long.MAX_VALUE) {
        schedule(ctx, true)
        return
      }
      store.edit().putLong("pending", earliest).apply()
      val manager = alarm(ctx)
      val op = operation(ctx)
      if (earliest == Long.MAX_VALUE) { manager.cancel(op); return }
      try {
        if (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms()) {
          manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, earliest, op)
          return
        }
      } catch (_: SecurityException) { /* access revoked */ }
      manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, earliest, op)
    }

    private fun show(ctx: Context, tag: String, plan: JSONObject, slot: JSONObject, follow: Boolean) {
      val current = Calendar.getInstance()
      val now = current.get(Calendar.HOUR_OF_DAY) * 60 + current.get(Calendar.MINUTE)
      val start = plan.getInt("quietStart")
      val end = plan.getInt("quietEnd")
      val quiet = if (start <= end) now in start until end else now >= start || now < end
      val channel = if (quiet) "medicine-reminders-quiet" else "medicine-reminders"
      val open = Intent(Intent.ACTION_VIEW, Uri.parse("medifill://schedule")).setPackage(ctx.packageName)
      val tap = PendingIntent.getActivity(ctx, 74, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val body = slot.getString(if (follow) "followBody" else "body")
      val notification = NotificationCompat.Builder(ctx, channel)
        .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
        .setContentTitle(slot.getString(if (follow) "followTitle" else "title"))
        .setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setPriority(if (quiet) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
        .setDefaults(if (quiet) 0 else Notification.DEFAULT_ALL)
        .setAutoCancel(true).setContentIntent(tap).build()
      try { tray(ctx).notify(tag, 1, notification) } catch (_: SecurityException) { }
    }
  }
}
