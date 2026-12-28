from scraper.categorizer import categorize, detect_region, detect_topic
from scraper.sources import Source


def src(region="world", topic=None):
    return Source("s", "S", "https://x.example/feed", "https://x.example", region, topic=topic)


def test_malawi_source_defaults_to_malawi_category():
    assert categorize("Council meets in Zomba", "", src("malawi")) == ("malawi", "malawi")


def test_sports_story_from_malawi_source_is_sports_with_malawi_region():
    cat, region = categorize("Flames win football match in Lilongwe", "The coach praised the striker.", src("malawi"))
    assert (cat, region) == ("sports", "malawi")


def test_topic_feed_forces_topic():
    assert categorize("Anything at all", "", src("world", topic="tech"))[0] == "tech"


def test_world_source_mentioning_africa_becomes_africa_region():
    assert detect_region("Floods hit Mozambique", "", "world") == "africa"
    assert categorize("Floods hit Mozambique", "", src("world")) == ("africa", "africa")


def test_world_source_mentioning_malawi_becomes_malawi_region():
    assert detect_region("Lake Malawi water levels fall", "", "world") == "malawi"


def test_plain_world_story_is_international():
    assert categorize("Parliament votes on new law", "", src("world")) == ("international", "world")


def test_business_keywords_in_title_win():
    cat, _ = categorize("Inflation and interest rate rise hit markets", "", src("world"))
    assert cat == "business"


def test_single_weak_description_hit_is_not_enough():
    assert detect_topic("Quiet day in town", "A company was mentioned.") is None


def test_acronym_AI_needs_capitals():
    assert detect_topic("New AI chatbot arrives", "") == "tech"
    assert detect_topic("Said he would", "") is None


def test_whole_word_matching_avoids_false_hits():
    # 'app' must not match inside 'happen', 'bank' not inside 'bankrupt'
    assert detect_topic("Will it happen", "happen happen") is None


def test_education_and_science():
    assert detect_topic("Students sit exams as schools reopen", "") == "education"
    assert detect_topic("Scientists find new species", "The research team found a fossil.") == "science"
