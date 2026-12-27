package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// github.com sends this to the newest published release
// (…/releases/tag/vX.Y.Z). Unlike GitHub's API, the website isn't limited to
// 60 requests an hour per address, which a shared one (VPN) can use up.
const latestReleaseURL = "https://github.com/Misaka545/ayame/releases/latest"

// LatestRelease returns the address of the newest release on GitHub. The web
// app reads the version from it (src/lib/updates.js); the page itself isn't
// downloaded.
func (a *App) LatestRelease() (string, error) {
	return latestRelease(latestReleaseURL)
}

func latestRelease(address string) (string, error) {
	client := &http.Client{
		Timeout: 20 * time.Second,
		// Only the first answer is wanted: where it redirects to.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	req, err := http.NewRequest(http.MethodHead, address, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Ayame")
	res, err := client.Do(req)
	if err != nil {
		return "", errors.New("Couldn't reach GitHub.")
	}
	res.Body.Close()
	if res.StatusCode == http.StatusTooManyRequests {
		return "", errors.New("github-busy")
	}
	if res.StatusCode < 300 || res.StatusCode >= 400 {
		return "", fmt.Errorf("GitHub answered %d.", res.StatusCode)
	}
	location, err := res.Location()
	if err != nil {
		return "", errors.New("GitHub sent an unreadable answer.")
	}
	return location.String(), nil
}

// Each release has the installer and, next to it, its SHA-256 (CI writes
// both; .github/workflows/ci.yml).
const releaseDownloadURL = "https://github.com/Misaka545/ayame/releases/download"

var versionPattern = regexp.MustCompile(`^\d+\.\d+\.\d+$`)

func installerName(version string) string {
	return "Ayame-" + version + "-windows-setup.exe"
}

// InstallUpdate downloads the installer of `version`, checks it against the
// release's checksum, and runs it silently into this copy's folder; the app
// quits so it can be replaced, and the installer's helper opens it again.
// Progress (0–100) is sent as the "update:progress" event.
func (a *App) InstallUpdate(version string) error {
	if !versionPattern.MatchString(version) {
		return errors.New("That isn't a version.")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	exe, _ = filepath.EvalSymlinks(exe)
	base := releaseDownloadURL + "/v" + version + "/" + installerName(version)
	client := &http.Client{Timeout: 10 * time.Minute}

	want, err := fetchChecksum(client, base+".sha256")
	if err != nil {
		return err
	}
	dir := filepath.Join(os.TempDir(), "Ayame-update")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	setup := filepath.Join(dir, installerName(version))
	err = download(client, base, setup, want, func(pct int) {
		if a.ctx != nil {
			runtime.EventsEmit(a.ctx, "update:progress", pct)
		}
	})
	if err != nil {
		return err
	}
	if err := runInstaller(setup, filepath.Dir(exe), exe); err != nil {
		return err
	}
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
	return nil
}

// fetchChecksum reads a "<hex>  <file>" checksum file.
func fetchChecksum(client *http.Client, address string) (string, error) {
	res, err := client.Get(address)
	if err != nil {
		return "", errors.New("Couldn't reach GitHub.")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("This release has no checksum (%d).", res.StatusCode)
	}
	line, _ := bufio.NewReader(io.LimitReader(res.Body, 4096)).ReadString('\n')
	sum := strings.ToLower(strings.TrimSpace(strings.Fields(line + " ")[0]))
	if len(sum) != 64 {
		return "", errors.New("The release's checksum is unreadable.")
	}
	if _, err := hex.DecodeString(sum); err != nil {
		return "", errors.New("The release's checksum is unreadable.")
	}
	return sum, nil
}

// download saves `address` to `path` if its SHA-256 is `want`; otherwise
// nothing is left behind.
func download(client *http.Client, address, path, want string, progress func(int)) error {
	res, err := client.Get(address)
	if err != nil {
		return errors.New("Couldn't reach GitHub.")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("Couldn't download the update (%d).", res.StatusCode)
	}
	tmp := path + ".part"
	file, err := os.Create(tmp)
	if err != nil {
		return err
	}
	hash := sha256.New()
	counter := &progressWriter{total: res.ContentLength, report: progress}
	_, err = io.Copy(io.MultiWriter(file, hash, counter), res.Body)
	if cerr := file.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(tmp)
		return errors.New("The download was interrupted.")
	}
	if hex.EncodeToString(hash.Sum(nil)) != want {
		os.Remove(tmp)
		return errors.New("The download doesn't match the release's checksum.")
	}
	os.Remove(path)
	return os.Rename(tmp, path)
}

type progressWriter struct {
	total, done int64
	last        int
	report      func(int)
}

func (w *progressWriter) Write(p []byte) (int, error) {
	w.done += int64(len(p))
	if w.total > 0 && w.report != nil {
		if pct := int(w.done * 100 / w.total); pct != w.last {
			w.last = pct
			w.report(pct)
		}
	}
	return len(p), nil
}
