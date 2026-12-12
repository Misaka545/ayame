package main

import (
	"errors"
	"fmt"
	"net/http"
	"time"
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
