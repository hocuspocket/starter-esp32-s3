# Written by tools/carts.js from hocus.json. Do not edit: change hocus.json, then npm run carts.
set(HOCUS_CART_SRCS
    "${CMAKE_CURRENT_LIST_DIR}/scarf-trick/scarf_trick.c"
    "${CMAKE_CURRENT_LIST_DIR}/scarf-trick/assets.c"
    "${CMAKE_CURRENT_LIST_DIR}/curtain-call/curtain_call.c"
    "${CMAKE_CURRENT_LIST_DIR}/curtain-call/assets.c")
set(HOCUS_CART_DIRS
    "${CMAKE_CURRENT_LIST_DIR}"
    "${CMAKE_CURRENT_LIST_DIR}/scarf-trick"
    "${CMAKE_CURRENT_LIST_DIR}/curtain-call")
set(HOCUS_CART_WRAPV
    "${CMAKE_CURRENT_LIST_DIR}/scarf-trick/scarf_trick.c"
    "${CMAKE_CURRENT_LIST_DIR}/curtain-call/curtain_call.c")
