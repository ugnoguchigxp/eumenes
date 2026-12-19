import { describe, expect, test } from "bun:test";
import {
	isPublicIpAddress,
	OutboundUrlError,
	resolveSafeOutboundUrl,
} from "../src/outbound-url";

describe("isPublicIpAddress", () => {
	test("accepts public IPv4 and IPv6 global unicast addresses", () => {
		for (const ip of [
			"1.1.1.1",
			"8.8.8.8",
			"93.184.216.34",
			"100.63.255.255",
			"100.128.0.0",
			"172.15.255.255",
			"172.32.0.0",
			"2606:2800:220:1:248:1893:25c8:1946",
			"2001:4860:4860::8888",
		]) {
			expect(isPublicIpAddress(ip)).toBe(true);
		}
	});

	test("rejects private, loopback, link-local, CGNAT, documentation, multicast, and tunneled ranges", () => {
		for (const ip of [
			"0.0.0.0",
			"10.0.0.1",
			"100.64.0.1",
			"100.127.255.254",
			"127.0.0.1",
			"169.254.169.254",
			"172.16.0.1",
			"172.31.255.255",
			"192.0.0.1",
			"192.0.2.1",
			"192.31.196.1",
			"192.52.193.1",
			"192.88.99.1",
			"192.168.1.1",
			"192.175.48.1",
			"198.18.0.1",
			"198.19.255.255",
			"198.51.100.1",
			"203.0.113.1",
			"224.0.0.1",
			"240.0.0.1",
			"255.255.255.255",
			"::1",
			"::",
			"fc00::1",
			"fd00::1",
			"fe80::1",
			"fe80::1%eth0",
			"::ffff:127.0.0.1",
			"2001::1", // Teredo
			"2001:2::1", // benchmarking
			"2001:10::1", // ORCHID
			"2001:20::1", // ORCHIDv2
			"2001:db8::1", // documentation
			"2002:c000:0201::1", // 6to4
			"3fff::1", // documentation
			"not-an-ip",
			"010.0.0.1",
		]) {
			expect(isPublicIpAddress(ip)).toBe(false);
		}
	});
});

describe("resolveSafeOutboundUrl", () => {
	test("resolves valid public HTTPS URL without hitting DNS for literals", async () => {
		let calls = 0;
		const literal = await resolveSafeOutboundUrl(
			"https://93.184.216.34/hook",
			async () => {
				calls++;
				return [];
			},
		);
		expect(calls).toBe(0);
		expect(literal.addresses).toEqual([
			{ address: "93.184.216.34", family: 4 },
		]);

		const host = await resolveSafeOutboundUrl(
			"https://example.com/hook",
			async () => [{ address: "93.184.216.34", family: 4 }],
		);
		expect(host.url.hostname).toBe("example.com");
		expect(host.addresses).toEqual([{ address: "93.184.216.34", family: 4 }]);
	});

	test("rejects invalid length, syntax, scheme, credentials, non-standard ports, and local hostnames", async () => {
		const resolver = async () => [
			{ address: "93.184.216.34", family: 4 as const },
		];
		const badUrls = [
			"",
			"   ",
			`https://example.com/${"a".repeat(2050)}`,
			"not a url",
			"file:///etc/passwd",
			"ftp://example.com/file",
			"https://user:pass@example.com/",
			"https://user@example.com/",
			"https://example.com:8443/",
			"http://example.com:8080/",
			"https://localhost/",
			"https://api.localhost./",
			"https://printer.local/",
			"https://home.arpa/",
			"https://router.home.arpa/",
		];
		for (const raw of badUrls) {
			await expect(
				resolveSafeOutboundUrl(raw, resolver),
			).rejects.toBeInstanceOf(OutboundUrlError);
		}
	});

	test("rejects empty, oversized, malformed, mismatched-family, and mixed private DNS answers", async () => {
		await expect(
			resolveSafeOutboundUrl("https://example.com/", async () => []),
		).rejects.toThrow(/no addresses/);
		await expect(
			resolveSafeOutboundUrl("https://example.com/", async () =>
				Array.from({ length: 65 }, () => ({
					address: "93.184.216.34",
					family: 4 as const,
				})),
			),
		).rejects.toThrow(/too many addresses/);
		await expect(
			resolveSafeOutboundUrl(
				"https://example.com/",
				async () => "bad" as never,
			),
		).rejects.toThrow(/invalid result/);
		await expect(
			resolveSafeOutboundUrl("https://example.com/", async () => [
				{ address: "93.184.216.34", family: 6 },
			]),
		).rejects.toThrow(/Private or reserved/);
		await expect(
			resolveSafeOutboundUrl("https://example.com/", async () => [
				{ address: "93.184.216.34", family: 4 },
				{ address: "127.0.0.1", family: 4 },
			]),
		).rejects.toThrow(/Private or reserved/);
	});

	test("marks DNS resolver errors as retryable OutboundUrlError", async () => {
		const cause = new Error("ENOTFOUND");
		try {
			await resolveSafeOutboundUrl("https://example.com/", async () => {
				throw cause;
			});
			throw new Error("should have thrown");
		} catch (error) {
			expect(error).toBeInstanceOf(OutboundUrlError);
			expect((error as OutboundUrlError).retryable).toBe(true);
			expect((error as OutboundUrlError).cause).toBe(cause);
		}
	});
});
