package com.mrvoje.plumcast.sleep

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Turns the screen off for the sleep timer (.ai/specs/sleep-timer.md). Ordinary apps can't press power or put
 * Android to sleep; a device admin with the force-lock policy may call lockNow(). On a TV box the box then goes to
 * standby and, with HDMI-CEC, the TV turns off too. Every call fails soft: false, never an exception to JS.
 */
class SleepModule : Module() {
  private val context: Context?
    get() = appContext.reactContext

  private fun admin(ctx: Context) = ComponentName(ctx, SleepAdminReceiver::class.java)

  private fun policy(ctx: Context) = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager

  private fun askIntent(ctx: Context) = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
    .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin(ctx))
    .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, ctx.getString(R.string.plumcast_sleep_admin_explanation))

  override fun definition() = ModuleDefinition {
    Name("PlumcastSleep")

    /** Whether this device has Android's "allow device admin" screen (some TV boxes, maybe Fire TV, don't). */
    Function("canAsk") {
      val ctx = context ?: return@Function false
      try {
        askIntent(ctx).resolveActivity(ctx.packageManager) != null
      } catch (e: Exception) {
        false
      }
    }

    Function("isAllowed") {
      val ctx = context ?: return@Function false
      try {
        policy(ctx)?.isAdminActive(admin(ctx)) == true
      } catch (e: Exception) {
        false
      }
    }

    /** Opens Android's permission screen over the app; false when it can't be shown. */
    Function("askToAllow") {
      val activity = appContext.currentActivity ?: return@Function false
      try {
        activity.startActivity(askIntent(activity))
        true
      } catch (e: Exception) {
        Log.w("Plumcast", "Could not ask for the sleep timer permission", e)
        false
      }
    }

    /** Screen off now; false when not allowed (the caller already closed the player, the device's own sleep follows). */
    Function("turnOff") {
      val ctx = context ?: return@Function false
      try {
        val dpm = policy(ctx) ?: return@Function false
        if (!dpm.isAdminActive(admin(ctx))) return@Function false
        dpm.lockNow()
        true
      } catch (e: Exception) {
        Log.w("Plumcast", "Could not turn the screen off", e)
        false
      }
    }

    /** Gives the permission back (Settings), so Plumcast can be uninstalled normally again. */
    Function("revoke") {
      val ctx = context ?: return@Function false
      try {
        policy(ctx)?.removeActiveAdmin(admin(ctx))
        true
      } catch (e: Exception) {
        false
      }
    }
  }
}
