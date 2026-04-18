from checker import build_domain_rbls, build_ip_rbls


def test_rbl_catalog_uses_supplied_spec_entries_without_abusix():
    ip_total = len(build_ip_rbls("dqs-key", None))
    domain_total = len(build_domain_rbls("dqs-key", None))
    total = ip_total + domain_total

    assert ip_total == 27
    assert domain_total == 18
    assert total == 45


def test_rbl_catalog_uses_supplied_spec_entries_with_abusix():
    ip_total = len(build_ip_rbls("dqs-key", "abusix-key"))
    domain_total = len(build_domain_rbls("dqs-key", "abusix-key"))
    total = ip_total + domain_total

    assert ip_total == 30
    assert domain_total == 19
    assert total == 49
