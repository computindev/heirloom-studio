import Cocoa
import SwiftUI
import PhotosUI
import CoreTransferable
import UniformTypeIdentifiers
import ImageIO

// Only files explicitly picked in the system UI cross into the local library.
// A provider URL expires when its callback returns. Copy one asset at a time.
@available(macOS 13.0, *)
private struct SelectedFile: Transferable {
    let url: URL
    let movie: Bool
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { received in
            try stage(received.file, movie: true)
        }
        FileRepresentation(importedContentType: .image) { received in
            try stage(received.file, movie: false)
        }
    }
    private static func stage(_ src: URL, movie: Bool) throws -> SelectedFile {
        let dst = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            .appendingPathExtension(src.pathExtension.lowercased())
        try FileManager.default.copyItem(at: src, to: dst)
        return SelectedFile(url: dst, movie: movie)
    }
    func export(to base: URL) throws {
        let ext = url.pathExtension
        if movie || ["jpeg","jpg","png","webp"].contains(ext) {
            if movie && !["mp4","mov","m4v"].contains(ext) { throw CocoaError(.fileReadUnsupportedScheme) }
            try FileManager.default.copyItem(at: url, to: base.appendingPathExtension(ext))
            return
        }
        // HEIC and other Apple photo formats become upright JPEG copies.
        // Do not propagate location metadata to the derivative.
        let dst = base.appendingPathExtension("jpg")
        let options: [CFString:Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 4096
        ]
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let output = CGImageDestinationCreateWithURL(dst as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
        else { throw CocoaError(.fileReadCorruptFile) }
        CGImageDestinationAddImage(output, image, [kCGImageDestinationLossyCompressionQuality:0.95] as CFDictionary)
        guard CGImageDestinationFinalize(output) else { throw CocoaError(.fileWriteUnknown) }
    }
}

@available(macOS 13.0, *)
struct AlbumPicker: View {
    let imports: URL
    let openStudio: () -> Void
    @State private var items: [PhotosPickerItem] = []
    @State private var album = "Recuerdos"
    @State private var progress = ""
    @State private var busy = false
    @State private var completed = false

    var body: some View {
        VStack(alignment:.leading,spacing:18) {
            Label("Desde Fotos",systemImage:"photo.on.rectangle.angled").font(.largeTitle)
            Text("Elige hasta 200 fotos y vídeos, o 30 vídeos sin fotos. Las copias se guardan en tu Mac. Fotos puede descargar originales de iCloud.")
            TextField("Nombre del álbum",text:$album).disabled(busy)
            HStack {
                PhotosPicker(selection:$items,maxSelectionCount:200,selectionBehavior:.ordered,
                             matching:.any(of:[.videos,.images]),preferredItemEncoding:.current) {
                    Label("Elegir recuerdos",systemImage:"photo.stack")
                }.disabled(busy)
                Text("\(items.count) seleccionados").foregroundColor(.secondary)
                Spacer()
                Button("Importar") { Task { await runImport() } }
                    .disabled(items.isEmpty || busy).keyboardShortcut(.defaultAction)
            }
            if busy { ProgressView().controlSize(.small) }
            Text(progress).font(.callout).fixedSize(horizontal:false,vertical:true)
            if completed { Button("Abrir el estudio",action:openStudio) }
        }.padding(28).frame(width:510)
    }

    @MainActor private func runImport() async {
        guard !busy else {return}
        busy = true
        completed = false
        defer { busy = false }
        let fm = FileManager.default
        let key = String(UUID().uuidString.prefix(8))
        let stage = imports.appendingPathComponent(".ingest-"+key)
        let name = album.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !name.isEmpty, name.utf8.count<=120, !name.hasPrefix("."), !name.contains("/"), !name.contains(":") else {
            progress = "Elige un nombre corto sin barras ni dos puntos."
            return
        }
        var photos = 0
        do {
            try fm.createDirectory(at:imports,withIntermediateDirectories:true)
            try fm.createDirectory(at:stage,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
            defer { try? fm.removeItem(at:stage) }
            for (index,item) in items.enumerated() {
                progress = "Copiando \(index+1) de \(items.count)…"
                guard let file = try await item.loadTransferable(type:SelectedFile.self) else {throw CocoaError(.fileReadCorruptFile)}
                defer { try? fm.removeItem(at:file.url) }
                if !file.movie {photos += 1}
                let base = stage.appendingPathComponent(String(format:"%03d",index+1))
                try await Task.detached(priority:.userInitiated) {try file.export(to:base)}.value
            }
            guard photos>0 || items.count<=30 else {
                progress = "Reduce la selección a 30 vídeos o incluye fotos en el álbum."
                return
            }
            let label = name+" · "+key
            try fm.moveItem(at:stage,to:imports.appendingPathComponent(label))
            progress = "Álbum listo. En Nuevo proyecto elige «"+label+"»."+(photos>0 ? " Activa Incluir fotos." : "")
            completed = true
            items.removeAll()
        } catch {
            progress = "No se completó el lote. Comprueba el espacio y la disponibilidad de los originales en Fotos. Puedes volver a intentarlo."
        }
    }
}
