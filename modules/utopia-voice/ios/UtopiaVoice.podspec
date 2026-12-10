Pod::Spec.new do |s|
  s.name           = 'UtopiaVoice'
  s.version        = '1.0.0'
  s.summary        = 'Siri and Shortcuts for every app inside Utopia: the index the intents read, and the bridge to JS'
  s.author         = ''
  s.homepage       = 'https://github.com/vaddisrinivas/utopia'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
