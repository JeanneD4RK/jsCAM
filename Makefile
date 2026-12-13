# Modified 2026 by the jsCAM contributors; see git history.
EMXX      ?= em++
BOOST_DIR ?= ../boost_1_86_0
CAM_CPP   := js/cam-cpp.js
CPP_SRC   := cpp/cam.cpp cpp/vEngrave.cpp
CPP_DEPS  := $(CPP_SRC) cpp/cam.h cpp/offset.h cpp/FlexScan.h
EMFLAGS    = $(CPP_SRC) -I $(BOOST_DIR) -std=c++11 -Wall -Wextra -Wno-unused-function \
             -Wno-unused-parameter -Wno-unused-variable -Wno-logical-op-parentheses \
             -sSINGLE_FILE=1 -sALLOW_MEMORY_GROWTH=1 -sDISABLE_EXCEPTION_CATCHING=1 -sEXIT_RUNTIME=0 \
             -sEXPORTED_FUNCTIONS=_vPocket,_malloc,_free -sEXPORTED_RUNTIME_METHODS=ccall,HEAPU32 \
             -o $(CAM_CPP)
STANDALONE := jscam-standalone
SNAPSHOT_FILES = api config.js COPYING cpp docs examples index.html js jscut.css jscut.html \
                 LICENSES lib Makefile Material.svg README.md tests THIRD_PARTY_NOTICES.md
.PHONY: all debug test standalone clean
all: $(CAM_CPP)
# Rebuilt only when a C++ file changes; standalone reuses it.
$(CAM_CPP): $(CPP_DEPS)
	$(EMXX) $(EMFLAGS) -O3
debug:
	$(EMXX) $(EMFLAGS) -O0 -sASSERTIONS=1
test:
	@set -e; for t in tests/*.js; do node "$$t"; done
standalone: $(CAM_CPP)
	rm -rf $(STANDALONE) $(STANDALONE).tar.gz
	mkdir $(STANDALONE)
	cp -a $(SNAPSHOT_FILES) $(STANDALONE)
	tar czf $(STANDALONE).tar.gz $(STANDALONE)
clean:
	rm -rf $(STANDALONE) $(STANDALONE).tar.gz $(CAM_CPP)
