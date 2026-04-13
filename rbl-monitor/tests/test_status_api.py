from checker import build_domain_rbls, build_ip_rbls


def test_rbl_catalog_uses_supplied_spec_entries_without_abusix():
    total = len(build_ip_rbls("dqs-key", None)) + len(
        build_domain_rbls("dqs-key", None)
    )

    assert total == 53


def test_rbl_catalog_uses_supplied_spec_entries_with_abusix():
    total = len(build_ip_rbls("dqs-key", "abusix-key")) + len(
        build_domain_rbls("dqs-key", "abusix-key")
    )

    assert total == 57
