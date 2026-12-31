import Cocoa

struct Runtime {
    let cwd: URL
    let env: [String:String]
    let node: URL
    let imports: URL
    let version: String
    static let fm = FileManager.default

    static func prepare() throws -> Runtime {
        guard let resources=Bundle.main.resourceURL else { throw CocoaError(.fileNoSuchFile) }
        let config=try JSONDecoder().decode([String:String].self,from:Data(contentsOf:resources.appendingPathComponent("local.json")))
        let user=fm.homeDirectoryForCurrentUser
        let support=try fm.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("Heirloom Studio")
        let version=config["version"] ?? "local"
        let root: URL
        let data: URL
        var env=ProcessInfo.processInfo.environment
        if let path=config["root"] {
            root=URL(fileURLWithPath:path,isDirectory:true)
            data=root
            env["PATH"]=config["path"]
        } else {
            let checkout=user.appendingPathComponent("Developer/heirloom-studio")
            data=fm.fileExists(atPath:checkout.appendingPathComponent("package.json").path) ? checkout : support.appendingPathComponent("Biblioteca")
            root=support.appendingPathComponent("versions/"+version)
            let dirs=["/opt/homebrew/opt/node@24/bin","/usr/local/opt/node@24/bin","/opt/homebrew/opt/ffmpeg-full/bin","/usr/local/opt/ffmpeg-full/bin",user.appendingPathComponent(".local/share/heirloom-tools/bin").path,"/opt/homebrew/bin","/usr/local/bin","/usr/bin","/bin"]
            env["PATH"]=dirs.joined(separator:":")
            if !fm.fileExists(atPath:root.appendingPathComponent("package.json").path) {
                let parent=root.deletingLastPathComponent()
                let temp=parent.appendingPathComponent(UUID().uuidString)
                try fm.createDirectory(at:temp,withIntermediateDirectories:true)
                defer {try? fm.removeItem(at:temp)}
                let extract=Process()
                extract.executableURL=URL(fileURLWithPath:"/usr/bin/tar")
                extract.arguments=["-xzf",resources.appendingPathComponent("studio.tar.gz").path,"-C",temp.path]
                try extract.run()
                extract.waitUntilExit()
                guard extract.terminationStatus==0 else {throw CocoaError(.fileReadCorruptFile)}
                try fm.moveItem(at:temp,to:root)
            }
        }
        let dirs=(env["PATH"] ?? "").split(separator:":").map(String.init)
        let candidates=[config["node"]].compactMap{$0}+dirs.map{$0+"/node"}
        guard let path=candidates.first(where:{fm.isExecutableFile(atPath:$0)}) else {throw CocoaError(.fileNoSuchFile)}
        let node=URL(fileURLWithPath:path)
        let paths=Process()
        paths.executableURL=node
        paths.arguments=["mac/locations.mjs",data.path]
        paths.currentDirectoryURL=root
        paths.environment=env
        let out=Pipe()
        paths.standardOutput=out
        try paths.run()
        let payload=out.fileHandleForReading.readDataToEndOfFile()
        paths.waitUntilExit()
        let settings=try JSONDecoder().decode([String:String].self,from:payload)
        guard paths.terminationStatus==0,let library=settings["IMPORT_ROOT"] else {throw CocoaError(.fileReadCorruptFile)}
        env.merge(settings){_,new in new}
        env["HEIRLOOM_TV_PLAYER"]=Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS/HeirloomTV").path
        return Runtime(cwd:root,env:env,node:node,imports:URL(fileURLWithPath:library,isDirectory:true),version:version)
    }
}

struct Builds: Decodable {
    struct Run: Decodable {
        let id: Int
        let head_sha: String
    }
    let workflow_runs: [Run]
}
