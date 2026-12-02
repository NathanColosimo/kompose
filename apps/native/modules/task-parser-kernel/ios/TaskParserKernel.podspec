Pod::Spec.new do |s|
  s.name           = 'TaskParserKernel'
  s.version        = '1.0.0'
  s.summary        = 'The task parser model\'s math for Kompose, in C.'
  s.description    = 'The task parser model\'s math for Kompose, in C.'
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

  s.source_files = "**/*.{h,c,swift}"
  # The kernel is 15 times slower at Xcode's default -Os, which doesn't
  # vectorize its loops, and 50 times slower in a debug build's -O0.
  s.compiler_flags = '-O3'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
