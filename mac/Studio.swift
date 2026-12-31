import Cocoa

// Finder launcher for an installed checkout. The two child processes belong to
// this instance. We never stop a process that already occupied localhost.
final class Studio: NSObject, NSApplicationDelegate {
    private let address = URL(string:"http://127.0.0.1:3000/")!
    private var children: [Process] = []
    private var item: NSStatusItem!
    private var stopping = false
    private var ready = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
        item.button?.title = "Heirloom"
        let menu = NSMenu()
        menu.addItem(withTitle:"Abrir estudio", action:#selector(openStudio), keyEquivalent:"o").target = self
        menu.addItem(withTitle:"Salir y detener el estudio", action:#selector(NSApplication.terminate(_:)), keyEquivalent:"q").target = NSApp
        item.menu = menu
        do {
            let file = Bundle.main.url(forResource:"local", withExtension:"json")!
            let config = try JSONDecoder().decode([String:String].self, from:Data(contentsOf:file))
            let cwd = URL(fileURLWithPath:config["root"]!, isDirectory:true)
            let web = try launch(cwd, config, ["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port","3000","--strictPort"])
            waitForWeb(web, cwd, config, 90)
        } catch { fail("Vuelve a instalar el lanzador desde la carpeta de Heirloom.") }
    }
    private func launch(_ cwd:URL, _ config:[String:String], _ args:[String]) throws -> Process {
        let task = Process()
        task.executableURL = URL(fileURLWithPath:config["node"]!)
        task.arguments = args
        task.currentDirectoryURL = cwd
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = config["path"]
        task.environment = env
        task.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async { [weak self] in
                self?.fail("No se pudo mantener el estudio abierto. Comprueba el puerto 3000 y las dependencias.")
            }
        }
        try task.run()
        children.append(task)
        return task
    }
    private func waitForWeb(_ web:Process,_ cwd:URL,_ config:[String:String],_ remaining:Int) {
        guard !stopping, web.isRunning else { return }
        guard remaining>0 else { fail("La página no responde en el puerto 3000."); return }
        var request = URLRequest(url:address, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:2)
        request.httpMethod = "GET"
        URLSession.shared.dataTask(with:request){ data,response,_ in
            let ok = (response as? HTTPURLResponse)?.statusCode == 200 && String(decoding:data ?? Data(),as:UTF8.self).contains("Heirloom Studio")
            DispatchQueue.main.asyncAfter(deadline:.now()+0.5){
                guard !self.stopping,web.isRunning else { return }
                if !ok { self.waitForWeb(web,cwd,config,remaining-1); return }
                do {
                    _ = try self.launch(cwd,config,["--import","tsx","src/server/jobs/worker.ts"])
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
