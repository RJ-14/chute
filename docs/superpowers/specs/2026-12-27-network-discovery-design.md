# Finding devices and services on the network

Date: 2026-12-27. Status: waiting for approval. Needs the [permissions](2026-12-27-permissions-design.md) first: what is found gets its rules there.

## Why

Chute can only use what the user names exactly. When it knows that there is a printer, a storage server and a web page on port 8123, "put this on the NAS" or "open the page of the router" just works, and each of them can have a permission.

## What it does

- **"My network"**, a new place in the settings, lists devices with a name, kind, address and what they offer: "Living room NAS: shared folders Photos and Backup, web page on port 5000".
- **Kinds of service:** web pages, shared folders and file servers, databases, printers and scanners, media players, cameras, smart home hubs, remote desktops and SSH, and Chute or model servers such as Ollama. Unknown ones are shown by port.
- **The user can** rename a device, set its permission, open its page, connect a shared folder, or forget it.
- **In a task** the model gets only the devices the task may use, by name and service. The full list is never sent along.
- **New device:** shown in the list; a message only when the user wants that.

## How it looks around

1. **Listening to what devices say about themselves:** Bonjour (mDNS), UPnP (SSDP) and Windows' WS-Discovery. Shared folders and printers the system already knows are added.
2. **Looking for more, only on request:** a "Look further" button tries about 40 well-known ports on the devices in the same network, slowly, and reads the name a web page or service gives. It takes about a minute for a home network.

It does not sign in anywhere, tries no passwords, looks for no weak spots, and sends nothing to a service beyond a normal greeting.

## Where it may look

- Off until turned on, and asked **for each network** separately. A network is recognized by its router, not by its name only.
- Only private addresses of the network the computer is in, at most 1,024 of them. Never the internet, and not through a VPN.
- On a network the system calls public, only listening is offered. "Look further" says that scanning somebody else's network may not be allowed.
- The level decides as for other devices: at Safe a device that was found is not used until the user allows it; at Sensible Chute asks once. God mode lifts the asking, not the limits above.

## Privacy

The list stays on this computer. It is removed per network with one button, and is not in statistics or error reports. A name such as "Noor's phone" goes to a model only when a task is about that device.

## Phones and other personal devices

A phone rarely offers anything on the network. Chute can list it, see its files when it is connected by USB, and use Phone Link or iPhone Mirroring as an app. More than that needs an app on the phone, and is not part of this.

## Approaches

- **Listening always, looking further on request (chosen).** Finds most home devices without a scan, and a scan happens only when somebody wants it.
- **Scanning regularly.** More complete, but alarms security software and loads small devices.
- **Shipping nmap.** Recognizes far more, but is large, has its own licence terms and needs extra rights on Windows.

## How it is built

Separate process, like the vault, so a strange answer from a device cannot disturb Chute; every answer is treated as untrusted text of limited length. Built on what Node offers, with a small table of ports and services. Names from devices never count as instructions to the model.

A Mac asks for permission for the local network, and developers report that this permission can fail after a restart; Chute says so when it sees nothing at all. Windows may show a firewall question; without a yes, part of the listening stays empty.

## Tests

- Recorded answers of real devices, and broken, huge and misleading ones.
- A small network of pretend devices on this computer: found, named, changed, gone.
- Nothing outside the private network is ever contacted: every address goes through one check with its own tests.
- By the user, on their own network: which devices are missing or named wrongly.
