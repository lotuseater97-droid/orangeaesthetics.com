# Orange Aesthetics Check-In — Windows demo

A small, unsigned .NET Framework 4.8 Windows tray companion. No additional subscription, no keyboard hooks, no browser-focus dependency. Explicitly select the USB serial scanner (COM port plus WMI USB device instance identity). The device is checked again before reconnecting and submitting. The scanner must support serial/virtual COM output with CR or LF terminator and the configured baud/8N1/no-handshake settings. Test real hardware before use; not a promise of Tera-specific serial driver compatibility.

**Development only.** No real patient data, real member codes, actual reception deployment, Practice Fusion access, or hosted connections. The program only permits literal loopback HTTP, using an expiring synthetic station credential with no staff access. No patient name, raw scan logging or offline queue. Scanner beep means hardware decode; the generic notification from the program indicates server-confirmed demo arrival. Unknown outcomes require checking the staff arrival list before scanning again. One request at a time; input arriving during an in-flight request may be discarded and must be rescanned after staff review. Codes expire quickly. Physical device replug, Windows session changes, permissions and station provisioning still need testing.

## Build and run the isolated demo

Use the Windows CI artifact from the exact reviewed commit, or run `powershell -File app/windows-checkin/build.ps1` with .NET Framework 4.8. Start the existing disposable PostgreSQL 16 fixture and install the locked app dependencies. Refer to app/server/README.md for service configuration. Generate a fresh synthetic station credential in the local operator's PowerShell session:

```powershell
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes); $rng.Dispose()
$env:OA_DEMO_STATION_TOKEN = 'oas1_' + [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
$env:OA_SYNTHETIC_BACKEND = '1'
$env:OA_DISPOSABLE_POSTGRES = '1'
$env:OA_SYNTHETIC_PORT = '8789'
# Supply OA_SYNTHETIC_OWNER_TOKEN separately only if an owner view is needed.
npm run start:member-demo --prefix app/server
```

In the local operator's session, transfer the demo credential securely to the masked setup field; do not save or share it in plain text, commit it or use a real login. Provisioned station expires after 8 hours or when the disposable database is destroyed. Start the executable, select the designated USB-COM device, enter serial baud and local server port, and save. Settings are encrypted with Windows DPAPI for the current user. Tray menu includes Pause/Resume, Settings and Exit. Use only invented accounts and codes from the local member portal. Staff station arrival queue is separate from personal staff scan history; use Refresh. Native notifications may be suppressed by Windows settings; staff must check the server queue. No hardware or live patient operation tested by CI.

Optional Windows startup: from a permanent folder containing the reviewed exe and startup.ps1, explicitly run `powershell -File startup.ps1 -Mode Enable`; use Disable to remove the shortcut. Do not enable for live reception until production review. This launches at user sign-in (not a Windows service). The PC and signed-in session must remain awake. Exit the tray program, remove shortcut and delete its DPAPI file under LocalAppData/OrangeAesthetics/CheckinDemo to uninstall the demo. No real server credential provisioned; production HTTPS, revocable station enrollment/rotation, code signing, operational review, device testing, patient identity and appointment validation remain gates.
