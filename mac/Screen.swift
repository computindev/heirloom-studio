import Cocoa
import AVFoundation
import AVKit

// One local export per window. The system route picker handles the receiver,
// authentication and playback without giving the TV an HTTP URL for Studio.
final class Screening: NSObject, NSApplicationDelegate, NSWindowDelegate {
    let player = AVPlayer()
    let window = NSWindow(contentRect: NSRect(x:0,y:0,width:960,height:596),
                          styleMask:[.titled,.resizable,.closable,.miniaturizable],
                          backing:.buffered,defer:false)
    let message = NSTextField(labelWithString:"Elige AirPlay o reproduce en esta pantalla.")
    var route: NSKeyValueObservation?
    var ready: NSKeyValueObservation?
    var resumed = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard CommandLine.arguments.count == 3,
              let seconds = Double(CommandLine.arguments[2]), seconds.isFinite, seconds >= 0 else {
            NSApp.terminate(nil); return
        }
        let view = AVPlayerView()
        view.controlsStyle = .floating
        view.videoGravity = .resizeAspect
        view.showsFullScreenToggleButton = true
        player.allowsExternalPlayback = true
        player.preventsDisplaySleepDuringVideoPlayback = true
        view.player = player
        let picker = AVRoutePickerView(frame:.zero)
        picker.player = player
        picker.toolTip = "Elegir una pantalla AirPlay"
        let content = NSView()
        window.contentView = content
        for child in [view as NSView, picker, message] {
            child.translatesAutoresizingMaskIntoConstraints = false
            content.addSubview(child)
        }
        NSLayoutConstraint.activate([
            picker.trailingAnchor.constraint(equalTo:content.trailingAnchor,constant:-18),
            picker.topAnchor.constraint(equalTo:content.topAnchor,constant:8),
            picker.widthAnchor.constraint(equalToConstant:40),picker.heightAnchor.constraint(equalToConstant:40),
            message.leadingAnchor.constraint(equalTo:content.leadingAnchor,constant:18),
            message.trailingAnchor.constraint(equalTo:picker.leadingAnchor,constant:-10),
            message.centerYAnchor.constraint(equalTo:picker.centerYAnchor),
            view.topAnchor.constraint(equalTo:content.topAnchor,constant:56),
            view.bottomAnchor.constraint(equalTo:content.bottomAnchor),
            view.leadingAnchor.constraint(equalTo:content.leadingAnchor),
            view.trailingAnchor.constraint(equalTo:content.trailingAnchor)
        ])
        window.title = "Heirloom TV"
        window.minSize = NSSize(width:580,height:380)
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.collectionBehavior = [.fullScreenPrimary]
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        let item = AVPlayerItem(url:URL(fileURLWithPath:CommandLine.arguments[1]))
        route = player.observe(\.isExternalPlaybackActive,options:[.new]) { [weak self] player,_ in
            let connected = player.isExternalPlaybackActive
            DispatchQueue.main.async {
                guard let self else {return}
                if connected {
                    self.message.stringValue = "AirPlay conectado. Usa los controles para reproducir."
                } else {
                    self.player.pause()
                    self.message.stringValue = "AirPlay desconectado. Vuelve a elegir la TV o continúa en el Mac."
                }
            }
        }
        ready = item.observe(\.status,options:[.new]) { [weak self] item,_ in
            DispatchQueue.main.async {
                guard let self else {return}
                if item.status == .failed {
                    self.message.stringValue = "No se pudo abrir la película. Vuelve a exportarla en Studio."
                } else if item.status == .readyToPlay && !self.resumed {
                    self.resumed = true
                    self.player.seek(to:CMTime(seconds:seconds,preferredTimescale:600),toleranceBefore:.zero,toleranceAfter:.zero)
                }
            }
        }
        player.replaceCurrentItem(with:item)
    }
    func windowWillClose(_ notification:Notification) {
        player.pause()
        player.replaceCurrentItem(with:nil)
        NSApp.terminate(nil)
    }
}
let application = NSApplication.shared
let screening = Screening()
application.setActivationPolicy(.regular)
application.delegate = screening
application.run()
