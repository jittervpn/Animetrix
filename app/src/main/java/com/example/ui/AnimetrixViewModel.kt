package com.example.ui

import com.example.adblock.AdBlockerEngine
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import androidx.lifecycle.ViewModel

data class AnimetrixUiState(
  val currentUrl: String = AdBlockerEngine.HOME_URL,
  val isLoading: Boolean = true,
  val hasInitialPageLoaded: Boolean = false,
  val hasError: Boolean = false,
  val canGoBack: Boolean = false,
)

class AnimetrixViewModel : ViewModel() {

  private val _uiState = MutableStateFlow(AnimetrixUiState())
  val uiState: StateFlow<AnimetrixUiState> = _uiState.asStateFlow()

  fun onPageStarted(url: String) {
    _uiState.update {
      it.copy(
        currentUrl = url,
        isLoading = true,
        hasError = false,
      )
    }
  }

  fun onProgressChanged(progress: Int) {
    _uiState.update { state ->
      val loaded = state.hasInitialPageLoaded || progress >= 75
      state.copy(
        isLoading = progress < 100,
        hasInitialPageLoaded = loaded,
      )
    }
  }

  fun onPageFinished(url: String, canBack: Boolean) {
    _uiState.update { state ->
      state.copy(
        currentUrl = url,
        isLoading = false,
        hasInitialPageLoaded = true,
        canGoBack = canBack,
      )
    }
  }

  fun onNavigationStateUpdated(canBack: Boolean) {
    _uiState.update { it.copy(canGoBack = canBack) }
  }

  fun onPageError() {
    _uiState.update {
      it.copy(
        isLoading = false,
        hasInitialPageLoaded = true,
        hasError = true,
      )
    }
  }

  fun clearError() {
    _uiState.update {
      it.copy(hasError = false, isLoading = true)
    }
  }
}
