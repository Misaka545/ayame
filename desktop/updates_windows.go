package main

import (
	"os/exec"
	"syscall"
)

// runInstaller starts the installer silently, into `dir`, and opens `exe`
// again once it's done. It goes through cmd's "start", which asks Windows
// for administrator rights (one prompt) the way a double-click would; the
// short wait lets this copy quit before its files are replaced.
func runInstaller(setup, dir, exe string) error {
	line := `cmd.exe /d /c "ping -n 3 127.0.0.1 >nul & start "" /wait "` + setup + `" /S /D=` + dir + ` & start "" "` + exe + `""`
	cmd := exec.Command("cmd.exe")
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CmdLine:       line,
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	return cmd.Start()
}
