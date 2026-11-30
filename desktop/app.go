package main

import (
	"context"
	"path/filepath"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// App is bound to the frontend as window.go.main.App.
type App struct {
	ctx  context.Context
	host *SyncHost
}

func NewApp() *App {
	return &App{}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.host = NewSyncHost(filepath.Join(appDataDir(), "sync.json"), func(id, body string) {
		// Hand the request to the web app, which owns the library (IndexedDB);
		// it answers through RespondSync.
		runtime.EventsEmit(a.ctx, "sync:request", id, body)
	})
}

func (a *App) shutdown(ctx context.Context) {
	if a.host != nil {
		a.host.Stop()
	}
}

// StartSyncHost lets phones on the same network sync with this computer.
func (a *App) StartSyncHost() (HostStatus, error) {
	return a.host.Start()
}

// StopSyncHost closes the sync port.
func (a *App) StopSyncHost() HostStatus {
	a.host.Stop()
	return a.host.Status()
}

// GetSyncHostStatus reports whether the host is running and how to reach it.
func (a *App) GetSyncHostStatus() HostStatus {
	return a.host.Status()
}

// ResetPairing issues a new token, so previously paired phones must scan again.
func (a *App) ResetPairing() (HostStatus, error) {
	return a.host.ResetToken()
}

// RespondSync delivers the web app's answer to a pending sync request.
func (a *App) RespondSync(id string, response string) {
	a.host.Respond(id, response)
}
