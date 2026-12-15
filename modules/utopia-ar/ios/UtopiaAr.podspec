Pod::Spec.new do |s|
  s.name           = 'UtopiaAr'
  s.version        = '1.0.0'
  s.summary        = 'Augmented reality: ARKit and RealityKit'
  s.author         = ''
  s.homepage       = 'https://github.com/vaddisrinivas/utopia'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.frameworks = 'ARKit', 'RealityKit'
end
