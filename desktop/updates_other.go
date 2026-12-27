//go:build !windows

package main

import "errors"

// Updates install themselves only on Windows.
func runInstaller(setup, dir, exe string) error {
	return errors.New("Updating in place only works on Windows.")
}
