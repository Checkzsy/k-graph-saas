import sys


def test_import_k_graph_saas_does_not_eagerly_import_knowledge(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.delitem(sys.modules, "k_graph_saas", raising=False)
    monkeypatch.delitem(sys.modules, "k_graph_saas.modules.knowledge", raising=False)

    import k_graph_saas

    assert k_graph_saas.get_version() == k_graph_saas.__version__
    assert "k_graph_saas.modules.knowledge" not in sys.modules
