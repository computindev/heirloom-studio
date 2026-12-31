import AppKit

// Draw an aperture on a warm gradient. Produce native macOS icon sizes.
let folder = URL(fileURLWithPath: CommandLine.arguments[1])
for points in [16,32,128,256,512] {
    for scale in [1,2] {
        let side = points * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:side,pixelsHigh:side,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:bitmap)
        let x = CGFloat(side)/1024
        let context = NSGraphicsContext.current!.cgContext
        context.scaleBy(x:x,y:x)
        let card = NSBezierPath(roundedRect:NSRect(x:77,y:77,width:870,height:870),xRadius:202,yRadius:202)
        NSGradient(starting:NSColor(calibratedRed:1,green:0.48,blue:0.25,alpha:1),ending:NSColor(calibratedRed:0.75,green:0.18,blue:0.07,alpha:1))!.draw(in:card,angle:-85)
        let paper = NSColor(calibratedRed:1,green:0.97,blue:0.87,alpha:1)
        paper.setStroke()
        context.translateBy(x:512,y:512)
        let ring = NSBezierPath(ovalIn:NSRect(x:-291,y:-291,width:582,height:582))
        ring.lineWidth=58
        ring.stroke()
        for _ in 0..<6 {
            let blade = NSBezierPath()
            blade.move(to:NSPoint(x:-260,y:112))
            blade.line(to:NSPoint(x:62,y:112))
            blade.lineWidth=46
            blade.lineCapStyle = .round
            blade.stroke()
            context.rotate(by:.pi/3)
        }
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 2 ? "@2x" : ""
        let file = folder.appendingPathComponent("icon_\(points)x\(points)\(suffix).png")
        try bitmap.representation(using:.png,properties:[:])!.write(to:file)
    }
}
