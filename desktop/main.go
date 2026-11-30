package main

import (
	"embed"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

// The web app, built by `npm run build:desktop` into desktop/frontend/dist.
//
//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := NewApp()

	err := wails.Run(&options.App{
		Title:            "Ayame",
		Width:            1200,
		Height:           820,
		MinWidth:         380,
		MinHeight:        560,
		BackgroundColour: &options.RGBA{R: 15, G: 16, B: 18, A: 255},
		// The web app draws its own title bar to match the app's look. Windows
		// keeps the resize borders, shadow, rounded corners and snapping.
		Frameless:   true,
		AssetServer: &assetserver.Options{Assets: assets},
		OnStartup:   app.startup,
		OnShutdown:  app.shutdown,
		Bind:        []interface{}{app},
		// One window per user: two instances would fight over the library
		// database and the sync port.
		SingleInstanceLock: &options.SingleInstanceLock{UniqueId: "ayame-desktop-1d6f3c"},
		Windows: &windows.Options{
			// Keep the WebView profile (and so the IndexedDB library) in a fixed
			// place, no matter where the .exe is run from.
			WebviewUserDataPath: filepath.Join(appDataDir(), "webview"),
		},
	})
	if err != nil {
		println("Error:", err.Error())
		os.Exit(1)
	}
}

// appDataDir is %APPDATA%\Ayame on Windows.
func appDataDir() string {
	base, err := os.UserConfigDir()
	if err != nil {
		base = "."
	}
	return filepath.Join(base, "Ayame")
}
