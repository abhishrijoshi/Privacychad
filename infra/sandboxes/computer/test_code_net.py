import asyncio
import importlib.machinery
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent


def load(name, file):
    loader = importlib.machinery.SourceFileLoader(name, str(HERE / file))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


proxy = load("code_proxy", "rakazo-code-proxy")
net = load("code_net", "rakazo-code-net")


class SiteRuleTest(unittest.TestCase):
    sites = ["pypi.org", "*.github.com", "registry.npmjs.org"]

    def test_exact_and_wildcard(self):
        self.assertTrue(proxy.site_allowed("pypi.org", self.sites))
        self.assertTrue(proxy.site_allowed("PyPI.org.", self.sites))
        self.assertTrue(proxy.site_allowed("api.github.com", self.sites))
        self.assertTrue(proxy.site_allowed("a.b.github.com", self.sites))

    def test_wildcard_needs_a_name_under_it(self):
        self.assertFalse(proxy.site_allowed("github.com", self.sites))
        self.assertFalse(proxy.site_allowed("evilgithub.com", self.sites))

    def test_others_and_addresses_refused(self):
        self.assertFalse(proxy.site_allowed("files.pythonhosted.org", self.sites))
        self.assertFalse(proxy.site_allowed("pypi.org.evil.com", self.sites))
        self.assertFalse(proxy.site_allowed("1.2.3.4", ["1.2.3.4"]))
        self.assertFalse(proxy.site_allowed("[::1]", self.sites))
        self.assertFalse(proxy.site_allowed("", self.sites))

    def test_public_addresses_only(self):
        self.assertTrue(proxy.public_address("151.101.0.223"))
        for address in ["127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254", "::1", "fd00::1",
                        "::ffff:10.0.0.1", "100.64.0.1", "0.0.0.0"]:
            self.assertFalse(proxy.public_address(address), address)


class RequestHeadTest(unittest.TestCase):
    def test_connect(self):
        self.assertEqual(
            proxy.parse_request_head(b"CONNECT pypi.org:443 HTTP/1.1\r\nHost: pypi.org:443"),
            ("CONNECT", "pypi.org", 443, None),
        )

    def test_plain_http_drops_proxy_headers(self):
        method, host, port, rest = proxy.parse_request_head(
            b"GET http://deb.example.org:8080/a?b=1 HTTP/1.1\r\nHost: deb.example.org\r\n"
            b"Proxy-Authorization: Basic eA==\r\nConnection: keep-alive"
        )
        self.assertEqual((method, host, port), ("GET", "deb.example.org", 8080))
        self.assertTrue(rest.startswith(b"GET /a?b=1 HTTP/1.1\r\n"))
        self.assertNotIn(b"Proxy-Authorization", rest)
        self.assertIn(b"Connection: close", rest)

    def test_not_a_proxy_request(self):
        self.assertIsNone(proxy.parse_request_head(b"GET / HTTP/1.1\r\nHost: x"))
        self.assertIsNone(proxy.parse_request_head(b"CONNECT pypi.org HTTP/1.1"))
        self.assertIsNone(proxy.parse_request_head(b"nonsense"))


class PolicyTest(unittest.TestCase):
    def test_missing_or_bad_policy_fails_closed(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "policy.json")
            self.assertEqual(proxy.load_policy(path)["level"], "none")
            Path(path).write_text('{"level": "full", "sites": []}')
            self.assertEqual(proxy.load_policy(path)["level"], "none")
            Path(path).write_text('{"level": "limited", "sites": ["pypi.org"]}')
            self.assertEqual(proxy.load_policy(path), {"level": "limited", "sites": ["pypi.org"]})

    def test_prepare_keeps_only_valid_sites(self):
        policy = net.read_policy(json.dumps({
            "level": "limited",
            "sites": ["PyPI.org", "*.github.com", "*", "*.com", "10.0.0.1", "a b", 3],
        }))
        self.assertEqual(policy["sites"], ["pypi.org", "*.github.com"])

    def test_prepare_refuses_full_and_junk(self):
        for text in ['{"level": "full", "sites": []}', "[]", "not json"]:
            with self.assertRaises(SystemExit):
                net.read_policy(text)


class ProxyRefusalTest(unittest.TestCase):
    def run_request(self, request, policy):
        with tempfile.TemporaryDirectory() as folder:
            blocked = os.path.join(folder, "blocked.log")

            class Policies:
                def get(self):
                    return policy

            async def go():
                reader = asyncio.StreamReader()
                reader.feed_data(request)
                reader.feed_eof()
                written = []

                class Writer:
                    def write(self, data):
                        written.append(data)

                    async def drain(self):
                        pass

                    def close(self):
                        pass

                with patch.object(proxy, "BLOCKED_PATH", blocked):
                    await proxy.handle(reader, Writer(), Policies(), set())
                return b"".join(written)

            answer = asyncio.run(go())
            log = Path(blocked).read_text() if os.path.exists(blocked) else ""
            return answer, log

    def test_unlisted_site_is_refused_and_logged(self):
        answer, log = self.run_request(
            b"CONNECT evil.example:443 HTTP/1.1\r\n\r\n", {"level": "limited", "sites": ["pypi.org"]}
        )
        self.assertTrue(answer.startswith(b"HTTP/1.1 403"))
        self.assertIn(b"not on the allowed sites list", answer)
        self.assertIn("evil.example", log)

    def test_none_refuses_listed_sites_too(self):
        answer, log = self.run_request(
            b"CONNECT pypi.org:443 HTTP/1.1\r\n\r\n", {"level": "none", "sites": ["pypi.org"]}
        )
        self.assertTrue(answer.startswith(b"HTTP/1.1 403"))
        self.assertIn(b"Network access is off", answer)
        self.assertIn("pypi.org", log)

    def test_listed_site_with_private_address_is_refused(self):
        async def private(host, port):
            return None

        with patch.object(proxy, "resolve_public", private):
            answer, log = self.run_request(
                b"CONNECT internal.example.com:443 HTTP/1.1\r\n\r\n",
                {"level": "limited", "sites": ["internal.example.com"]},
            )
        self.assertTrue(answer.startswith(b"HTTP/1.1 403"))
        self.assertIn(b"private address", answer)


class BlockedLogTest(unittest.TestCase):
    def test_reads_only_after_offset_and_dedupes(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "blocked.log")
            Path(path).write_text(json.dumps({"host": "old.example"}) + "\n")
            offset = os.path.getsize(path)
            with open(path, "a") as handle:
                for host in ["a.example", "b.example", "a.example"]:
                    handle.write(json.dumps({"host": host}) + "\n")
            with patch.object(net, "BLOCKED_PATH", path), patch("builtins.print") as printed:
                net.blocked(offset)
            self.assertEqual([c.args[0] for c in printed.call_args_list], ["a.example", "b.example"])

    def test_ruleset_limits_only_the_code_group(self):
        self.assertIn("meta skgid 1001 jump code", net.RULESET)
        self.assertIn("tcp dport 3128 accept", net.RULESET)
        self.assertIn("ip daddr 127.0.0.11 reject", net.RULESET)
        self.assertTrue(net.RULESET.strip().splitlines()[-1].strip() == "}")


if __name__ == "__main__":
    unittest.main()
