# Dodaje do projektu Xcode (w CI, przed budowaniem): rozszerzenie widżetów (Live Activity, Dynamic Island,
# widżety ekranu głównego i blokady) oraz wtyczkę MeshLive w aplikacji. Wzór: Azimo (gdzieponiesie).
require 'xcodeproj'
proj_path = ARGV[0] || 'App/App.xcodeproj'
native = File.expand_path(ARGV[1] || 'native')
project = Xcodeproj::Project.open(proj_path)
app = project.targets.find { |t| t.name == 'App' }
raise 'brak targetu App' unless app
version = app.build_configurations.first.build_settings['MARKETING_VERSION'] || '1.0'
build = app.build_configurations.first.build_settings['CURRENT_PROJECT_VERSION'] || '1'

# --- wtyczka + wspólny model do aplikacji
plugin_group = project.main_group.find_subpath('App', true).new_group('Native')
%w[plugin/MeshLivePlugin.swift plugin/MeshTcpPlugin.swift plugin/MyViewController.swift MeshShared.swift].each do |rel|
  app.source_build_phase.add_file_reference(plugin_group.new_file(File.join(native, rel)))
end

# --- target rozszerzenia
ext = project.new_target(:app_extension, 'MeshWidgets', :ios, '16.2')
ext.product_reference.path = 'MeshWidgets.appex' if ext.product_reference
ext_group = project.main_group.new_group('MeshWidgets')
%w[widget/MeshWidgetBundle.swift widget/MeshStyle.swift widget/MeshHomeWidgets.swift widget/MeshLiveActivity.swift MeshShared.swift].each do |rel|
  ext.source_build_phase.add_file_reference(ext_group.new_file(File.join(native, rel)))
end
plist = ext_group.new_file(File.join(native, 'widget/Info.plist'))
ext.build_configurations.each do |c|
  s = c.build_settings
  s['PRODUCT_NAME'] = 'MeshWidgets'
  s['WRAPPER_EXTENSION'] = 'appex'
  s['INFOPLIST_FILE'] = plist.real_path.to_s
  s['PRODUCT_BUNDLE_IDENTIFIER'] = 'pl.meshcoresouth.meshspeed.Widgets'
  s['CODE_SIGN_ENTITLEMENTS'] = File.join(native, 'Widgets.entitlements')
  s['SWIFT_VERSION'] = '5.0'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '16.2'
  s['TARGETED_DEVICE_FAMILY'] = '1,2'
  s['SKIP_INSTALL'] = 'YES'
  s['MARKETING_VERSION'] = version
  s['CURRENT_PROJECT_VERSION'] = build
  s['CODE_SIGNING_ALLOWED'] = 'NO'
  s['CODE_SIGNING_REQUIRED'] = 'NO'
  s['LD_RUNPATH_SEARCH_PATHS'] = '$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks'
  s['ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME'] = ''
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
end
%w[SwiftUI WidgetKit ActivityKit AppIntents].each { |fw| ext.add_system_framework(fw) }

# --- osadzenie rozszerzenia w aplikacji
app.add_dependency(ext)
embed = app.new_copy_files_build_phase('Embed Foundation Extensions')
embed.symbol_dst_subfolder_spec = :plug_ins
bf = embed.add_file_reference(ext.product_reference)
bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }

# --- aplikacja: iOS 15 zostaje, ActivityKit ładowany słabo (karta działa od iOS 16.2)
app.build_configurations.each do |c|
  s = c.build_settings
  s['SWIFT_VERSION'] ||= '5.0'
  s['CODE_SIGN_ENTITLEMENTS'] = File.join(native, 'App.entitlements')
  flags = s['OTHER_LDFLAGS'] || ['$(inherited)']
  flags = [flags] if flags.is_a?(String)
  s['OTHER_LDFLAGS'] = flags + ['-weak_framework', 'ActivityKit', '-weak_framework', 'AppIntents']
end
project.save
puts "OK: MeshWidgets dodany (#{version} / #{build})"
