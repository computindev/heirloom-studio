import SwiftUI
import Cocoa

// Finder launcher for an installed checkout. The two child processes belong to
// this instance. We never stop a process that already occupied localhost.
final class Studio: NSObject, NSApplicationDelegate {
    private let address = URL(string:"http://127.0.0.1:3000/")!
    private var children: [Process] = []
    private var item: NSStatusItem!
    private var stopping = false
    private var ready = false
    private var runtime: Runtime?
    private var picker: NSWindow?
    private lazy var updates = NSMenuItem(title:"Buscar actualizaciones al abrir",action:#selector(toggleUpdates),keyEquivalent:"")

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
        item.button?.title = "Heirloom"
        let menu = NSMenu()
        menu.addItem(withTitle:"Abrir estudio", action:#selector(openStudio), keyEquivalent:"o").target = self
        menu.addItem(withTitle:"Importar desde Fotos…",action:#selector(photos),keyEquivalent:"i").target = self
        menu.addItem(withTitle:"Mostrar biblioteca",action:#selector(library),keyEquivalent:"l").target = self
        menu.addItem(.separator())
        updates.target = self
        updates.state = UserDefaults.standard.bool(forKey:"checkBuilds") ? .on : .off
        menu.addItem(updates)
        menu.addItem(withTitle:"Buscar una versión nueva…",action:#selector(manualCheck),keyEquivalent:"").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle:"Salir y detener el estudio", action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q").target = NSApp
        item.menu = menu
        do {
            let setup = try Runtime.prepare()
            runtime = setup
            let web = try launch(setup, ["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port","3000","--strictPort"])
            waitForWeb(web, setup, 90)
            if updates.state == .on {check(silent:true)}
        } catch { fail("Comprueba la instalación de Node 24 y vuelve a abrir la aplicación.") }
    }

    @objc private func library() {
        guard let url=runtime?.imports else {return}
        try? FileManager.default.createDirectory(at:url,withIntermediateDirectories:true)
        NSWorkspace.shared.open(url)
    }
    @objc private func photos() {
        guard let setup=runtime else {return}
        if #available(macOS 13.0, *) {
            if picker == nil {
                let content=AlbumPicker(imports:setup.imports,openStudio:{ [weak self] in self?.openStudio() })
                let window=NSWindow(contentViewController:NSHostingController(rootView:content))
                window.title="Heirloom Studio"
                window.isReleasedWhenClosed=false
                window.center()
                picker=window
            }
            NSApp.activate(ignoringOtherApps:true)
            picker?.makeKeyAndOrderFront(nil)
        }
    }
    @objc private func toggleUpdates(){
        let enabled=updates.state != .on
        updates.state=enabled ? .on : .off
        UserDefaults.standard.set(enabled,forKey:"checkBuilds")
        if enabled { check(silent:false) }
    }
    @objc private func manualCheck(){check(silent:false)}
    private func check(silent:Bool){
        guard let url=URL(string:"https://api.github.com/repos/computindev/heirloom-studio/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1") else {return}
        var request=URLRequest(url:url,timeoutInterval:15)
        request.setValue("Heirloom-Studio",forHTTPHeaderField:"User-Agent")
        URLSession.shared.dataTask(with:request){ data,_,_ in
            let list=try? JSONDecoder().decode(Builds.self,from:data ?? Data())
            DispatchQueue.main.async {
                guard !self.stopping else {return}
                let latest=list?.workflow_runs.first
                let changed=latest != nil && latest?.head_sha != self.runtime?.version
                if silent && !changed {return}
                let alert=NSAlert()
                alert.messageText=latest == nil ? "No se pudo consultar GitHub." : (changed ? "Hay otra compilación disponible." : "Estás usando la última compilación verificada.")
                if changed,let run=latest {
                    alert.informativeText="Consulta los cambios y descarga el instalador de GitHub. Los vídeos y la biblioteca permanecen en tu Mac."
                    alert.addButton(withTitle:"Ver en GitHub")
                    alert.addButton(withTitle:"Ahora no")
                    if alert.runModal() == .alertFirstButtonReturn, let page=URL(string:"https://github.com/computindev/heirloom-studio/actions/runs/\(run.id)") {NSWorkspace.shared.open(page)}
                }else{alert.runModal()}
            }
        }.resume()
    }
    private func launch(_ setup:Runtime, _ args:[String]) throws -> Process {
        let task = Process()
        task.executableURL = setup.node
        task.arguments = args
        task.currentDirectoryURL = setup.cwd
        task.environment = setup.env
        task.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                self?.fail("No se pudo mantener el estudio abierto. Comprueba el puerto 3000 y las dependencias.")
            }
        }
        try task.run()
        children.append(task)
        return task
    }
    private func waitForWeb(_ web:Process,_ setup:Runtime,_ remaining:Int) {
        guard !stopping, web.isRunning else { return }
        guard remaining>0 else { fail("La página no responde en el puerto 3000."); return }
        var request = URLRequest(url:address, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:2)
        request.httpMethod = "GET"
        URLSession.shared.dataTask(with:request){ data,response,_ in
            let ok = (response as? HTTPURLResponse)?.statusCode == 200 && String(decoding:data ?? Data(),as:UTF8.self).contains("Heirloom Studio")
            DispatchQueue.main.asyncAfter(deadline:.now()+0.5){
                guard !self.stopping,web.isRunning else { return }
                if !ok { self.waitForWeb(web,setup,remaining-1); return }
                do {
                    _ = try self.launch(setup,["--import","tsx","src/server/jobs/worker.ts"])
                    self.ready = true
                    self.openStudio()
                } catch { self.fail("No se pudo iniciar el procesador de vídeo.") }
            }
        }.resume()
    }
    @objc func openStudio(){
        guard ready else {return}
        if let brave = NSWorkspace.shared.urlForApplication(withBundleIdentifier:"com.brave.Browser"){
            NSWorkspace.shared.open([address],withApplicationAt:brave,configuration:NSWorkspace.OpenConfiguration(),completionHandler:nil)
        } else { NSWorkspace.shared.open(address) }
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{
        openStudio()
        return true
    }
    private func fail(_ message:String){
        if stopping {return}
        stopping = true
        let alert = NSAlert()
        alert.messageText = "Heirloom Studio"
        alert.informativeText = message
        alert.runModal()
        NSApp.terminate(nil)
    }
    func applicationWillTerminate(_ notification:Notification){
        stopping = true
        for child in children.reversed() where child.isRunning {child.terminate()}
    }
}
let app = NSApplication.shared
let delegate = Studio()
app.setActivationPolicy(.accessory)
app.delegate = delegate
app.run()
