// chute-mac-sound: gives Chute the sound of this computer, without Chute's own voice, and plays it on at a volume of choice.
// It is a process of its own: whenever it ends, however it ends, macOS turns the sound back to normal.
// Needs macOS 14.2; Chute does not start it on anything older.
// In: one line at a time, "volume 0.3" or "own 123,456" (processes of Chute). Out: 16-bit mono at 16 kHz. Messages go to stderr.
import AudioToolbox
import CoreAudio
import Foundation

func say(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }
func stop(_ why: String) -> Never { say("failed " + why); exit(1) }

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}
let system = AudioObjectID(kAudioObjectSystemObject)

func processObject(_ pid: pid_t) -> AudioObjectID? {
    var a = address(kAudioHardwarePropertyTranslatePIDToProcessObject), pid = pid, id = AudioObjectID(kAudioObjectUnknown), size = UInt32(MemoryLayout<AudioObjectID>.size)
    let ok = AudioObjectGetPropertyData(system, &a, UInt32(MemoryLayout<pid_t>.size), &pid, &size, &id)
    return ok == noErr && id != kAudioObjectUnknown ? id : nil
}
func defaultOutput() -> (id: AudioObjectID, uid: String)? {
    var a = address(kAudioHardwarePropertyDefaultOutputDevice), id = AudioObjectID(kAudioObjectUnknown), size = UInt32(MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(system, &a, 0, nil, &size, &id) == noErr, id != kAudioObjectUnknown else { return nil }
    var b = address(kAudioDevicePropertyDeviceUID), uid: Unmanaged<CFString>?, n = UInt32(MemoryLayout<CFString?>.size)
    guard AudioObjectGetPropertyData(id, &b, 0, nil, &n, &uid) == noErr, let uid else { return nil }
    return (id, uid.takeRetainedValue() as String)
}

/// Written by the reader of stdin, read by the audio thread. A moment of the old value does no harm.
let wanted = UnsafeMutablePointer<Float>.allocate(capacity: 1)
wanted.pointee = 1

final class Mixer {
    private var tap = AudioObjectID(kAudioObjectUnknown)
    private var device = AudioObjectID(kAudioObjectUnknown)
    private var proc: AudioDeviceIOProcID?
    private var own: [pid_t] = []
    private var excluded: [AudioObjectID] = []
    private let description = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
    private let queue = DispatchQueue(label: "chute.sound", qos: .userInteractive)
    private let writer = DispatchQueue(label: "chute.sound.out")
    private var rate = 48_000.0
    private var gain: Float = 1
    private var sum: Float = 0, count: Float = 0, position = 0.0
    private var output = ""

    private func objects() -> [AudioObjectID] { ([getpid()] + own).compactMap(processObject).sorted() }

    /// A process only counts for the system from its first sound on, so this is looked at again whenever one appears.
    func setOwn(_ pids: [pid_t]) { own = pids; refresh() }
    func refresh() {
        let now = objects()
        guard now != excluded else { return }
        excluded = now
        description.processes = now
        guard tap != kAudioObjectUnknown else { return }
        var a = address(kAudioTapPropertyDescription), d: Unmanaged<CATapDescription>? = Unmanaged.passUnretained(description)
        let ok = AudioObjectSetPropertyData(tap, &a, 0, nil, UInt32(MemoryLayout<Unmanaged<CATapDescription>?>.size), &d)
        say("own \(now.count) \(ok)")
    }

    func start() {
        excluded = objects()
        description.processes = excluded
        description.name = "Chute"
        description.isPrivate = true
        description.muteBehavior = .mutedWhenTapped
        var ok = AudioHardwareCreateProcessTap(description, &tap)
        guard ok == noErr else { stop("tap \(ok)") }
        guard let out = defaultOutput() else { stop("no output") }
        output = out.uid
        var a = address(kAudioTapPropertyFormat), format = AudioStreamBasicDescription(), size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        if AudioObjectGetPropertyData(tap, &a, 0, nil, &size, &format) == noErr, format.mSampleRate > 0 { rate = format.mSampleRate }
        let made: [String: Any] = [
            kAudioAggregateDeviceNameKey: "Chute", kAudioAggregateDeviceUIDKey: "dev.chute.sound.\(getpid())",
            kAudioAggregateDeviceMainSubDeviceKey: out.uid, kAudioAggregateDeviceIsPrivateKey: true, kAudioAggregateDeviceIsStackedKey: false, kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: out.uid]],
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: description.uuid.uuidString]],
        ]
        ok = AudioHardwareCreateAggregateDevice(made as CFDictionary, &device)
        guard ok == noErr else { stop("device \(ok)") }
        ok = AudioDeviceCreateIOProcIDWithBlock(&proc, device, queue) { [self] _, input, _, output, _ in mix(input, output) }
        guard ok == noErr, let proc else { stop("reader \(ok)") }
        ok = AudioDeviceStart(device, proc)
        guard ok == noErr else { stop("start \(ok)") }
        say("ready \(Int(rate))")
    }

    private func mix(_ input: UnsafePointer<AudioBufferList>, _ output: UnsafeMutablePointer<AudioBufferList>) {
        let ins = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)), outs = UnsafeMutableAudioBufferListPointer(output)
        // The tap comes after the inputs of the device itself, such as the microphone of a headset. Those are not used.
        guard let from = ins.last, let source = from.mData?.assumingMemoryBound(to: Float.self), from.mNumberChannels > 0 else { return }
        let channels = Int(from.mNumberChannels), frames = Int(from.mDataByteSize) / 4 / channels
        var g = gain
        // In small steps, or a change of volume clicks.
        let step = (wanted.pointee - gain) / Float(max(1, frames))
        for buffer in outs {
            guard let to = buffer.mData?.assumingMemoryBound(to: Float.self), buffer.mNumberChannels > 0 else { continue }
            let n = Int(buffer.mNumberChannels), length = Int(buffer.mDataByteSize) / 4 / n
            g = gain
            for i in 0..<length {
                for c in 0..<n { to[i * n + c] = i < frames ? source[i * channels + min(c, channels - 1)] * g : 0 }
                g += step
            }
        }
        gain = wanted.pointee
        var lump = [Int16]()
        lump.reserveCapacity(Int(Double(frames) * 16_000 / rate) + 2)
        for i in 0..<frames {
            var x: Float = 0
            for c in 0..<channels { x += source[i * channels + c] }
            sum += x / Float(channels); count += 1; position += 16_000 / rate
            if position >= 1 { position -= 1; lump.append(Int16(max(-1, min(1, sum / count)) * 32767)); sum = 0; count = 0 }
        }
        writer.async { lump.withUnsafeBytes { p in if write(1, p.baseAddress, p.count) < 0 { exit(0) } } }
    }

    /// Other headphones or another speaker: then it starts again there.
    var moved: Bool { defaultOutput()?.uid != output }
    func end() {
        if let proc { AudioDeviceStop(device, proc); AudioDeviceDestroyIOProcID(device, proc) }
        AudioHardwareDestroyAggregateDevice(device)
        AudioHardwareDestroyProcessTap(tap)
    }
}

setvbuf(stdout, nil, _IONBF, 0)
signal(SIGPIPE, SIG_IGN)
var mixer = Mixer()
var own: [pid_t] = CommandLine.arguments.dropFirst().first?.split(separator: ",").compactMap { pid_t($0) } ?? []
mixer.setOwn(own)
mixer.start()
let main = DispatchQueue.main
var processes = address(kAudioHardwarePropertyProcessObjectList), outputs = address(kAudioHardwarePropertyDefaultOutputDevice)
AudioObjectAddPropertyListenerBlock(system, &processes, main) { _, _ in mixer.refresh() }
AudioObjectAddPropertyListenerBlock(system, &outputs, main) { _, _ in
    guard mixer.moved else { return }
    mixer.end()
    mixer = Mixer()
    mixer.setOwn(own)
    mixer.start()
}
Thread.detachNewThread {
    while let line = readLine() {
        let parts = line.split(separator: " ")
        guard parts.count == 2 else { continue }
        if parts[0] == "volume", let v = Float(parts[1]), v.isFinite { wanted.pointee = max(0, min(1, v)) }
        if parts[0] == "own" { let pids = parts[1].split(separator: ",").compactMap { pid_t($0) }; main.async { own = pids; mixer.setOwn(pids) } }
    }
    // Chute is gone.
    main.async { mixer.end(); exit(0) }
}
dispatchMain()
