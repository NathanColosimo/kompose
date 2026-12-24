Pod::Spec.new do |s|
  s.name           = 'HourClock'
  s.version        = '1.0.0'
  s.summary        = 'The clock the phone is set to, for Kompose.'
  s.description    = 'The clock the phone is set to, for Kompose.'
  s.license        = 'UNLICENSED'
  s.author         = 'Kompose'
  s.homepage       = 'https://kompose.dev'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
