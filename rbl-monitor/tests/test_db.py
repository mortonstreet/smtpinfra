from db import get_delist_url


def test_abusix_delist_url_uses_lookup_search_route():
    assert (
        get_delist_url("46.224.61.102", "Abusix Black")
        == "https://lookup.abusix.com/search?q=46.224.61.102"
    )


def test_barracuda_delist_url_keeps_removal_request_route():
    assert (
        get_delist_url("46.224.61.102", "Barracuda")
        == "https://www.barracudacentral.org/rbl/removal-request"
    )
