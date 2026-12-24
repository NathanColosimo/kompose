package com.nathancolosimo.kompose.hourclock

import android.text.format.DateFormat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HourClockModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HourClock")

    Function("is24Hour") {
      DateFormat.is24HourFormat(appContext.reactContext ?: throw Exceptions.ReactContextLost())
    }
  }
}
