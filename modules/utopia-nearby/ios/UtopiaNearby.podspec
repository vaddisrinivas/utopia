Pod::Spec.new do |s|
  s.name           = 'UtopiaNearby'
  s.version        = '1.0.0'
  s.summary        = 'Your devices nearby: Bonjour, Bluetooth LE and a local socket'
  s.author         = ''
  s.homepage       = 'https://github.com/vaddisrinivas/utopia'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.frameworks = 'Network', 'CoreBluetooth'
end
