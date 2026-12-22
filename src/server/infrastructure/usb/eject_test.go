package usb

import "testing"

func TestPnpVetoTypeName(t *testing.T) {
	if got := pnpVetoTypeName(0); got != "None" {
		t.Fatalf("veto 0 = %q, want None", got)
	}
	if got := pnpVetoTypeName(3); got != "WindowsApp" {
		t.Fatalf("veto 3 = %q, want WindowsApp", got)
	}
	if got := pnpVetoTypeName(5); got != "OutstandingOpen" {
		t.Fatalf("veto 5 = %q, want OutstandingOpen", got)
	}
	if got := pnpVetoTypeName(99); got != "VetoType(99)" {
		t.Fatalf("veto 99 = %q, want VetoType(99)", got)
	}
}

func TestIsSafeEjectableDeviceID(t *testing.T) {
	cases := []struct {
		name    string
		id      string
		service string
		want    bool
	}{
		{"uasp_usb_hdd", `USB\VID_152D&PID_0578\MSFT300123456789ABCDEF`, "UASPStor", true},
		{"usbstor_flash", `USB\VID_0781&PID_5567\4C5300012345`, "USBSTOR", true},
		{"usb_composite", `USB\VID_0951&PID_1666\001A2B3C`, "usbccgp", true},
		{"root_hub", `USB\ROOT_HUB30\4&1A2B3C4D&0&0`, "USBHUB3", false},
		{"external_usb_hub_by_service", `USB\VID_05E3&PID_0608\5&12345&0&1`, "USBHUB3", false},
		{"external_usb_hub_v2", `USB\VID_05E3&PID_0608\5&12345&0&1`, "usbhub", false},
		{"pci_controller", `PCI\VEN_8086&DEV_A36D&SUBSYS_00000000`, "USBXHCI", false},
		{"acpi_node", `ACPI\PNP0A08\0`, "pci", false},
		{"pnp_root", `HTREE\ROOT\0`, "", false},
		{"empty_id", "", "USBSTOR", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := isSafeEjectableDeviceID(tc.id, tc.service); got != tc.want {
				t.Fatalf("isSafeEjectableDeviceID(%q, %q) = %v, want %v", tc.id, tc.service, got, tc.want)
			}
		})
	}
}
