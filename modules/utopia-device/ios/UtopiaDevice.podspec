Pod::Spec.new do |s|
  s.name           = 'UtopiaDevice'
  s.version        = '1.0.0'
  s.summary        = 'Alarms, document preview, picture labels and Spotlight'
  s.author         = ''
  s.homepage       = 'https://github.com/vaddisrinivas/utopia'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.weak_frameworks = 'AlarmKit'
  s.frameworks = 'QuickLook', 'Vision', 'UIKit', 'CoreSpotlight'
end
