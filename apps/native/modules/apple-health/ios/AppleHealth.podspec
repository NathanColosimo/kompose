Pod::Spec.new do |s|
  s.name           = 'AppleHealth'
  s.version        = '1.0.0'
  s.summary        = 'Reads daily totals from HealthKit for Kompose.'
  s.description    = 'Reads daily totals from HealthKit for Kompose.'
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
  s.frameworks = 'HealthKit'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
