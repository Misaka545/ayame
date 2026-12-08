package main

import (
	"net"
	"path/filepath"
	"strconv"
	"testing"
	"time"
)

func TestAnswerProbe(t *testing.T) {
	token := "abcdefghijklmnopqrstuvwx"
	if got := answerProbe([]byte(probePrefix+discoveryHint(token)), token, 47821); string(got) != "ayame-here:47821" {
		t.Fatalf("answer = %q", got)
	}
	for _, p := range []string{"", "hello", probePrefix, probePrefix + discoveryHint("another-token-0000000000")} {
		if got := answerProbe([]byte(p), token, 47821); got != nil {
			t.Errorf("answered %q with %q", p, got)
		}
	}
}

func TestDiscoveryOverUDP(t *testing.T) {
	h := NewSyncHost(filepath.Join(t.TempDir(), "host.json"), func(string, string) {})
	h.cfg.Port = 48731
	st, err := h.Start()
	if err != nil {
		t.Fatal(err)
	}
	defer h.Stop()

	conn, err := net.DialUDP("udp4", nil, &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: st.Port})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err := conn.Write([]byte(probePrefix + discoveryHint(st.Token))); err != nil {
		t.Fatal(err)
	}
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	buf := make([]byte, 64)
	n, err := conn.Read(buf)
	if err != nil {
		t.Fatal(err)
	}
	if want := answerPrefix + strconv.Itoa(st.Port); string(buf[:n]) != want {
		t.Fatalf("got %q, want %q", buf[:n], want)
	}
}
