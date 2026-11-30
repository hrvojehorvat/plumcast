package com.mrvoje.plumcast.sleep

import android.app.admin.DeviceAdminReceiver

/** The device admin behind the sleep timer (policy force-lock only, see res/xml/plumcast_sleep_admin.xml). */
class SleepAdminReceiver : DeviceAdminReceiver()
